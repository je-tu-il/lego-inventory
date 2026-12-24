/**
 * Analyse d'une notice LEGO officielle (PDF), sans IA :
 *   node scripts/manual-worker.mjs <dossier>
 * Le dossier contient booklets.json ([{file}]) et les PDF. Produit :
 *   - <livret>-<page>.jpg  : les pages, pour les feuilleter sur le téléphone
 *   - features.bin         : les repères visuels des pages (pour les reconnaître sur une photo)
 *   - index.json           : pour chaque page, la position des pièces et leur n° d'élément
 *
 * Le livret s'ouvre tout de suite : partial.json suit l'avancement. Les images viennent d'abord, en
 * partant de la page lue (want.json), puis l'inventaire, puis les pièces de chaque page. La
 * vérification d'ensemble, qui a besoin de tout, passe en dernier.
 *
 * Principe : la notice contient du vrai texte. Dans les pages d'inventaire (à la fin), chaque
 * image est suivie de « 2x » puis de son n° d'élément. Dans les étapes, il n'y a que « 2x »,
 * mais l'illustration est la même : on la compare à celles de l'inventaire.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import * as mupdf from "mupdf";
import sharp from "sharp";
import { extractFeatures, PAGE_MAX, PAGE_WIDTHS } from "../src/lib/page-match.mjs";

const DIR = isMainThread ? process.argv[2] : workerData.dir;
const VERSION = 1;
const SCALE = 3; // finesse d'analyse (3 px par point)
const VIEW_W = 1300; // largeur des pages affichées
const GRID = 24;

const writeJson = (name, data) => {
  const f = path.join(DIR, name);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(data));
  fs.renameSync(`${f}.tmp`, f);
};

function readWords(page) {
  const lines = [];
  page.toStructuredText("").walk({
    beginLine: (b) => lines.push({ t: "", b: [...b], s: 0 }),
    onChar: (c, _o, _f, size) => {
      const l = lines[lines.length - 1];
      l.t += c;
      l.s = size;
    },
  });
  // certains PDF écrivent deux fois le même texte au même endroit
  const seen = new Set();
  return lines
    .map((l) => ({ ...l, t: l.t.trim() }))
    .filter((l) => {
      const k = `${l.t}@${Math.round(l.b[0] / 3)},${Math.round(l.b[1] / 3)}`;
      return l.t && !seen.has(k) && seen.add(k);
    });
}

/** Isole le dessin situé juste au-dessus d'une étiquette « 2x » */
function drawingAbove(img, label, textMask) {
  const { d, w, h, n } = img;
  const [lx0, ly0, lx1, ly1] = label.b.map((v) => Math.round(v * SCALE));
  const lh = ly1 - ly0;
  // couleur de fond = couleur la plus fréquente autour de l'étiquette
  const hist = new Map();
  for (let x = lx0 - 4; x <= lx1 + 4; x += 1)
    for (const y of [ly0 - 1, ly1 + 1, Math.round((ly0 + ly1) / 2)]) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = (y * w + x) * n;
      const k = `${d[i] >> 2},${d[i + 1] >> 2},${d[i + 2] >> 2}`;
      const e = hist.get(k) || [0, i];
      e[0]++;
      hist.set(k, e);
    }
  const bgI = [...hist.values()].sort((a, b) => b[0] - a[0])[0]?.[1];
  if (bgI === undefined) return null;
  const bg = [d[bgI], d[bgI + 1], d[bgI + 2]];
  const ink = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h || textMask[y * w + x]) return false;
    const i = (y * w + x) * n;
    return Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2])) > 26;
  };
  const seeds = [];
  const top = Math.max(0, Math.round(ly0 - lh * 2.6));
  let found = -1;
  for (let y = ly0 + 2; y >= top && (found < 0 || found - y < 3); y--)
    for (let x = lx0 - 4; x <= lx1 + 14; x++)
      if (ink(x, y)) {
        seeds.push(y * w + x);
        if (found < 0) found = y;
      }
  if (!seeds.length) return null;
  const seen = new Set(seeds);
  const maxPx = w * h * 0.2;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let q = 0; q < seeds.length; q++) {
    const y = Math.floor(seeds[q] / w);
    const x = seeds[q] % w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (seeds.length > maxPx) return null;
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const k = (y + dy) * w + x + dx;
        if (!seen.has(k) && ink(x + dx, y + dy)) {
          seen.add(k);
          seeds.push(k);
        }
      }
  }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  if (seeds.length < 60 || bw < 8 || bh < 8 || bw > w * 0.5 || bh > h * 0.75) return null;
  // empreinte : grille GRID x GRID de couleurs + part de dessin
  const desc = new Float32Array(GRID * GRID * 4);
  const cnt = new Float32Array(GRID * GRID);
  for (const k of seeds) {
    const x = k % w;
    const y = Math.floor(k / w);
    const c = Math.min(GRID - 1, Math.floor(((y - y0) / bh) * GRID)) * GRID + Math.min(GRID - 1, Math.floor(((x - x0) / bw) * GRID));
    desc[c * 4] += d[k * n];
    desc[c * 4 + 1] += d[k * n + 1];
    desc[c * 4 + 2] += d[k * n + 2];
    cnt[c]++;
  }
  const cell = (bw / GRID) * (bh / GRID);
  for (let c = 0; c < cnt.length; c++) {
    if (!cnt[c]) continue;
    for (let j = 0; j < 3; j++) desc[c * 4 + j] /= cnt[c];
    desc[c * 4 + 3] = Math.min(1, cnt[c] / cell);
  }
  return { box: [x0, y0, x1 + 1, y1 + 1], desc, diag: Math.hypot(bw, bh), ratio: bw / bh };
}

function distance(a, b) {
  let mask = 0, area = 0, col = 0, both = 0;
  for (let c = 0; c < a.desc.length; c += 4) {
    const ma = a.desc[c + 3];
    const mb = b.desc[c + 3];
    mask += Math.abs(ma - mb);
    area += Math.max(ma, mb);
    const m = Math.min(ma, mb);
    if (m > 0.3) {
      col += m * (Math.abs(a.desc[c] - b.desc[c]) + Math.abs(a.desc[c + 1] - b.desc[c + 1]) + Math.abs(a.desc[c + 2] - b.desc[c + 2]));
      both += m;
    }
  }
  if (!both) return 9;
  return mask / area + col / both / 100 + 1.5 * Math.abs(Math.log(a.ratio / b.ratio));
}

const booklets = JSON.parse(fs.readFileSync(path.join(DIR, "booklets.json"), "utf8"));
const opened = new Map();
function loadPage(b, i) {
  if (!opened.has(b)) opened.set(b, mupdf.Document.openDocument(fs.readFileSync(path.join(DIR, booklets[b].file)), "application/pdf"));
  const page = opened.get(b).loadPage(i);
  const [x0, y0, x1, y1] = page.getBounds();
  return { page, x0, y0, W: x1 - x0, H: y1 - y0 };
}
const isLabel = (l) => /^\d{1,3}\s?x$/i.test(l.t);
const isElement = (l) => /^\d{5,8}$/.test(l.t);

/** L'image à feuilleter */
async function renderImage(b, i) {
  const { page, W } = loadPage(b, i);
  const view = page.toPixmap(mupdf.Matrix.scale(VIEW_W / W, VIEW_W / W), mupdf.ColorSpace.DeviceRGB, false);
  const width = view.getWidth(), height = view.getHeight(), stride = view.getStride();
  const all = Buffer.from(view.getPixels());
  const data = stride === width * 3 ? all : Buffer.concat(Array.from({ length: height }, (_, y) => all.subarray(y * stride, y * stride + width * 3)));
  view.destroy();
  page.destroy();
  const file = path.join(DIR, `${b}-${i + 1}.jpg`);
  await sharp(data, { raw: { width, height, channels: 3 } }).jpeg({ quality: 78 }).toFile(`${file}.tmp`);
  fs.renameSync(`${file}.tmp`, file);
}

/** Les repères visuels, pour reconnaître la page sur une photo */
function readFeatures(b, i) {
  const { page, W } = loadPage(b, i);
  const gp = page.toPixmap(mupdf.Matrix.scale(PAGE_WIDTHS[0] / W, PAGE_WIDTHS[0] / W), mupdf.ColorSpace.DeviceGray, false);
  const gw = gp.getWidth(), gh = gp.getHeight(), px = gp.getPixels(), stride = gp.getStride();
  const g = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) g[y * gw + x] = px[y * stride + x];
  gp.destroy();
  page.destroy();
  return extractFeatures({ g, w: gw, h: gh }, PAGE_WIDTHS, PAGE_MAX);
}

/** Les pièces dessinées sur la page */
function readParts(b, i) {
  const { page, x0, y0, W, H } = loadPage(b, i);
  const words = readWords(page).map((l) => ({ ...l, b: [l.b[0] - x0, l.b[1] - y0, l.b[2] - x0, l.b[3] - y0] }));
  const labels = words.filter(isLabel), elements = words.filter(isElement), found = [];
  if (labels.length) {
    const pm = page.toPixmap(mupdf.Matrix.scale(SCALE, SCALE), mupdf.ColorSpace.DeviceRGB, false);
    const img = { d: pm.getPixels(), w: pm.getWidth(), h: pm.getHeight(), n: pm.getNumberOfComponents() };
    const mask = new Uint8Array(img.w * img.h);
    for (const l of words) {
      const [a, c, e, f] = l.b.map((v) => Math.round(v * SCALE));
      for (let y = Math.max(0, c); y < Math.min(img.h, f); y++) mask.fill(1, y * img.w + Math.max(0, a), y * img.w + Math.min(img.w, e));
    }
    for (const l of labels) {
      const d = drawingAbove(img, l, mask);
      const lh = l.b[3] - l.b[1];
      // n° d'élément imprimé juste en dessous de « 2x » → page d'inventaire
      const el = elements.find((e) => Math.abs(e.b[0] - l.b[0]) < lh * 1.5 && e.b[1] - l.b[1] > lh * 0.3 && e.b[1] - l.b[1] < lh * 2);
      if (!d) {
        if (el) found.push({ item: { el: el.t, q: parseInt(l.t), box: norm([l.b[0], l.b[1] - lh * 3, Math.max(l.b[2], el.b[2]), el.b[3]], W, H), inv: 1 } });
        continue;
      }
      const lb = el ? el.b : l.b;
      const box = norm(
        [Math.min(d.box[0] / SCALE, l.b[0]), Math.min(d.box[1] / SCALE, l.b[1]), Math.max(d.box[2] / SCALE, lb[2]), Math.max(d.box[3] / SCALE, lb[3])],
        W, H
      );
      const item = { q: parseInt(l.t), box, pic: norm(d.box.map((v) => v / SCALE), W, H) };
      if (el) Object.assign(item, { el: el.t, inv: 1 });
      found.push({ item, size: l.s / H, ...d, diag: d.diag / H });
    }
    pm.destroy();
  }
  page.destroy();
  return found;
}

function norm(b, W, H) {
  return [b[0] / W, b[1] / H, b[2] / W, b[3] / H].map((v) => +Math.min(1, Math.max(0, v)).toFixed(4));
}
function median(a) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

if (!isMainThread) {
  sharp.concurrency(1);
  const tasks = { image: renderImage, parts: readParts, features: readFeatures };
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
const pages = [], stock = [], uses = [], feats = [], found = [];
const inventoryPages = new Set();
booklets.forEach((_, b) => {
  loadPage(b, 0).page.destroy();
  for (let i = 0; i < opened.get(b).countPages(); i++) {
    const { page, W, H } = loadPage(b, i);
    pages.push({ b, n: i + 1, r: +(W / H).toFixed(4), items: [] });
    page.destroy();
  }
});
const todo = { image: new Set(pages.keys()), parts: new Set(pages.keys()), features: new Set(pages.keys()) };
let finished = 0, unscanned = pages.length, lastWrite = 0;

const inventoryKnown = () => unscanned === 0 && [...inventoryPages].every((k) => found[k]);
const publish = (force) => {
  if (!force && Date.now() - lastWrite < 600) return;
  lastWrite = Date.now();
  const known = inventoryKnown();
  writeJson("partial.json", {
    version: VERSION,
    booklets,
    progress: finished / pages.length / 3,
    pages: pages.map((p, k) => (known && found[k] ? p : { ...p, items: [], wait: 1 })),
  });
};
const fillStock = () => {
  stock.length = 0;
  for (const page of found) for (const u of page ?? []) if (u.item.inv && u.desc) stock.push({ ...u, el: u.item.el, q: u.item.q });
};

/** Rapprochement provisoire d'une page : on n'affirme que ce qui est très net, sinon on propose. */
function guess(k) {
  for (const u of found[k] ?? []) {
    if (u.item.inv) continue;
    const seen = [];
    for (const l of stock.map((x) => ({ el: x.el, v: distance(u, x) })).sort((a, b) => a.v - b.v)) {
      if (seen.length >= 4) break;
      if (!seen.some((x) => x.el === l.el)) seen.push(l);
    }
    if (!seen.length) continue;
    if (seen[0].v < 0.6 && (seen[1]?.v ?? 9) - seen[0].v > 0.12) u.item.el = seen[0].el;
    else u.item.alt = seen.map((x) => x.el);
  }
}
const inventoryDone = () => {
  fillStock();
  found.forEach((_, k) => guess(k));
};

let want = 0;
const readWant = () => {
  try {
    const w = JSON.parse(fs.readFileSync(path.join(DIR, "want.json"), "utf8"));
    const k = pages.findIndex((p) => p.b === w.b && p.n === w.n);
    if (k >= 0) want = k;
  } catch {}
};
/** La première page à faire en avançant depuis la page lue, puis en reprenant au début */
const nearest = (set, max = pages.length) => {
  for (let d = 0; d < Math.min(max, pages.length); d++) if (set.has((want + d) % pages.length)) return (want + d) % pages.length;
  return -1;
};
function nextTask() {
  const inventory = [...inventoryPages].find((k) => todo.parts.has(k)) ?? -1;
  for (const [kind, k] of [
    ["image", nearest(todo.image, 5)],
    ["parts", inventory],
    ["parts", unscanned ? -1 : nearest(todo.parts, 10)],
    ["image", nearest(todo.image)],
    ["parts", nearest(todo.parts)],
    ["features", nearest(todo.features)],
  ]) if (k >= 0) return { kind, k };
  return null;
}

function receive({ kind, k, value, error }) {
  finished++;
  if (error) throw new Error(`page ${k + 1} : ${error}`);
  if (kind === "features") feats[k] = value;
  if (kind !== "parts") return;
  found[k] = value;
  pages[k].items = value.map((u) => u.item);
  if (!inventoryKnown()) return;
  if (inventoryPages.has(k)) inventoryDone();
  else guess(k);
}

const bytes = booklets.reduce((a, b) => a + fs.statSync(path.join(DIR, b.file)).size, 0);
const count = Math.max(1, Math.min(bytes > 90e6 ? 2 : 4, Math.floor(os.cpus().length / 2)));
await new Promise((resolve, reject) => {
  let busy = 0;
  const threads = Array.from({ length: count }, () => new Worker(new URL(import.meta.url), { workerData: { dir: DIR } }));
  const give = (t) => {
    readWant();
    const task = nextTask();
    if (!task) {
      if (!busy && !unscanned) resolve(Promise.all(threads.map((x) => x.terminate())));
      return;
    }
    todo[task.kind].delete(task.k);
    busy++;
    t.postMessage({ ...task, b: pages[task.k].b, i: pages[task.k].n - 1 });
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
      receive(m);
      publish();
      give(t);
    }));
    give(t);
  }
  publish(true);
  // Pendant que les premières images se font : repérer les pages d'inventaire, en partant de la fin
  const scan = () => safely(() => {
    for (let n = 0; n < 4 && unscanned > 0; n++) {
      const k = --unscanned;
      const { page } = loadPage(pages[k].b, pages[k].n - 1);
      const words = readWords(page);
      page.destroy();
      if (words.filter(isElement).length > 2 && words.some(isLabel)) inventoryPages.add(k);
    }
    if (unscanned) return setImmediate(scan);
    if (inventoryKnown()) inventoryDone();
    publish(true);
    if (!busy) give(threads[0]);
  });
  setImmediate(scan);
});

// Tout est lu : on refait le rapprochement avec l'ensemble, dans l'ordre des pages
fillStock();
pages.forEach((entry, k) => {
  for (const u of found[k]) {
    if (u.item.inv) continue;
    delete u.item.el;
    delete u.item.alt;
    uses.push({ entry, ...u });
  }
});

// Les étiquettes des pièces ont toutes la même taille ; les gros « 2x » des sous-ensembles (à refaire
// 2 fois) sont écrits plus gros : on ne les garde pas.
const bySize = new Map();
for (const u of uses) {
  const k = Math.round(u.size * 500);
  bySize.set(k, (bySize.get(k) || 0) + 1);
}
const mainSize = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] / 500;
for (const u of uses) if (u.size > mainSize * 1.35) u.big = true;
const steps = uses.filter((u) => !u.big);
for (const u of uses) if (u.big) u.entry.items = u.entry.items.filter((x) => x !== u.item);

// 1er passage : ressemblance seule → échelle étapes / inventaire ; 2e passage : + taille
if (stock.length) {
  const rank = (u, ratio) =>
    stock
      .map((s) => ({ s, v: distance(u, s) + (ratio ? 0.8 * Math.abs(Math.log(u.diag / s.diag / ratio)) : 0) }))
      .sort((a, b) => a.v - b.v);
  const first = steps.map((u) => ({ u, r: rank(u, 0)[0] }));
  const good = first.filter((f) => f.r.v < 0.6);
  const ratio = good.length > 5 ? median(good.map((f) => f.u.diag / f.r.s.diag)) : 0;
  const left = new Map(); // quantités de l'inventaire pas encore utilisées par une étape
  for (const x of stock) left.set(x.el, (left.get(x.el) || 0) + x.q);
  const ranked = steps.map((u) => {
    const seen = [];
    for (const l of rank(u, ratio)) {
      if (seen.length >= 4) break;
      if (!seen.some((x) => x.el === l.s.el)) seen.push({ el: l.s.el, v: l.v });
    }
    return { u, seen, margin: (seen[1]?.v ?? 9) - seen[0].v };
  });
  // Les plus nettes d'abord. Garde-fou : on ne peut pas utiliser plus de pièces que l'inventaire n'en
  // contient ; si le 1er choix est épuisé et que le 2e est presque aussi ressemblant, c'est le 2e.
  ranked.sort((a, b) => b.margin / (0.3 + b.seen[0].v) - a.margin / (0.3 + a.seen[0].v));
  for (const { u, seen } of ranked) {
    const fits = seen.filter((x) => (left.get(x.el) || 0) >= u.item.q && x.v - seen[0].v < 0.12);
    const pick = fits[0] || seen[0];
    const rival = fits.length ? fits[1] : seen[1];
    const sure = pick.v < 1.7 && (!rival || rival.v - pick.v > 0.03) && (fits.length > 0 || pick.v < 0.6);
    u.item.v = +pick.v.toFixed(2);
    if (sure) {
      u.item.el = pick.el;
      left.set(pick.el, (left.get(pick.el) || 0) - u.item.q);
    } else u.item.alt = seen.map((x) => x.el);
  }
}

// features.bin : pour chaque page [nombre, positions (float32), descripteurs (int32)]
fs.writeFileSync(
  path.join(DIR, "features.bin"),
  Buffer.concat(
    feats.flatMap((f) => [Buffer.from(Int32Array.of(f.n).buffer), Buffer.from(f.xy.buffer), Buffer.from(f.d.buffer)])
  )
);

writeJson("index.json", {
  version: VERSION,
  booklets,
  pages,
  inventory: stock.map((s) => [s.el, s.q]),
});
console.log(JSON.stringify({ pages: pages.length, inventory: stock.length, steps: steps.length, sure: steps.filter((u) => u.item.el).length }));
}
