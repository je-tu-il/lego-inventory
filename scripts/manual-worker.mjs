/**
 * Analyse d'une notice LEGO officielle (PDF), sans IA :
 *   node scripts/manual-worker.mjs <dossier>
 * Le dossier contient booklets.json ([{file}]) et les PDF. Produit :
 *   - <livret>-<page>.jpg  : les pages, pour les feuilleter sur le téléphone
 *   - features.bin         : les repères visuels des pages (pour les reconnaître sur une photo)
 *   - index.json           : pour chaque page, la position des pièces et leur n° d'élément
 *
 * Le livret s'ouvre tout de suite : partial.json suit l'avancement, want.json dit la page lue.
 * La lecture elle-même est dans src/lib/manual-core.mjs ; ici, les fichiers et la répartition
 * sur plusieurs processeurs.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import * as mupdf from "mupdf";
import sharp from "sharp";
import { createPlan, createReader, packFeatures } from "../src/lib/manual-core.mjs";

const DIR = isMainThread ? process.argv[2] : workerData.dir;
const writeJson = (name, data) => {
  const f = path.join(DIR, name);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(data));
  fs.renameSync(`${f}.tmp`, f);
};
const booklets = JSON.parse(fs.readFileSync(path.join(DIR, "booklets.json"), "utf8"));
const reader = createReader(mupdf, (b) => fs.readFileSync(path.join(DIR, booklets[b].file)));

async function renderImage(b, i) {
  const { data, width, height } = reader.readImage(b, i);
  const file = path.join(DIR, `${b}-${i + 1}.jpg`);
  await sharp(data, { raw: { width, height, channels: 3 } }).jpeg({ quality: 78 }).toFile(`${file}.tmp`);
  fs.renameSync(`${file}.tmp`, file);
}

if (!isMainThread) {
  sharp.concurrency(1);
  const tasks = { image: renderImage, parts: reader.readParts, features: reader.readFeatures };
  parentPort.on("message", async ({ kind, k, b, i }) => {
    try {
      parentPort.postMessage({ kind, k, value: await tasks[kind](b, i) });
    } catch (e) {
      parentPort.postMessage({ kind, k, error: String(e?.message ?? e) });
    }
  });
} else await main();

async function main() {
  // Le serveur et le téléphone passent avant l'analyse
  try { os.setPriority(10); } catch {}
  const plan = createPlan(booklets.flatMap((_, b) => reader.listPages(b)), booklets);
  let lastWrite = 0;
  const publish = (force) => {
    if (!force && Date.now() - lastWrite < 600) return;
    lastWrite = Date.now();
    writeJson("partial.json", plan.partial());
  };
  const readWant = () => {
    try {
      const w = JSON.parse(fs.readFileSync(path.join(DIR, "want.json"), "utf8"));
      plan.setWant(w.b, w.n);
    } catch {}
  };

  const bytes = booklets.reduce((a, b) => a + fs.statSync(path.join(DIR, b.file)).size, 0);
  const count = Math.max(1, Math.min(bytes > 90e6 ? 2 : 4, Math.floor(os.cpus().length / 2)));
  await new Promise((resolve, reject) => {
    let busy = 0;
    const threads = Array.from({ length: count }, () => new Worker(new URL(import.meta.url), { workerData: { dir: DIR } }));
    const give = (t) => {
      readWant();
      const task = plan.take();
      if (!task) {
        if (!busy && !plan.scanning()) resolve(Promise.all(threads.map((x) => x.terminate())));
        return;
      }
      busy++;
      t.postMessage(task);
    };
    const safely = (f) => {
      try {
        f();
      } catch (e) {
        reject(e);
      }
    };
    for (const t of threads) {
      t.on("error", reject);
      t.on("message", (m) => safely(() => {
        busy--;
        plan.receive(m);
        publish();
        give(t);
      }));
      give(t);
    }
    publish(true);
    // Pendant que les premières images se font : repérer les pages d'inventaire
    const scan = () => safely(() => {
      for (let n = 0; n < 4; n++) plan.scanNext(reader.isInventory);
      if (plan.scanning()) return setImmediate(scan);
      publish(true);
      if (!busy) give(threads[0]);
    });
    setImmediate(scan);
  });

  const { index, features, report } = plan.finish();
  fs.writeFileSync(path.join(DIR, "features.bin"), packFeatures(features));
  writeJson("index.json", index);
  console.log(JSON.stringify(report));
}
