/** Lecture des notices dans un fil séparé : l'écran reste fluide pendant l'analyse */
import * as mupdf from "mupdf";
import { createPlan, createReader, packFeatures, unpackFeatures } from "@/lib/manual-core.mjs";
import { findPage, type Gray } from "@/lib/page-match.mjs";

type Ask =
  | { type: "analyze"; urls: string[]; booklets: Array<{ file: string }> }
  | { type: "want"; b: number; n: number }
  | { type: "locate"; id: number; photo: Gray; features: ArrayBuffer }
  | { type: "gray"; key: string; gray: Gray | null };

const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
const pause = () => new Promise((r) => setTimeout(r, 0));
let plan: ReturnType<typeof createPlan> | null = null;
const grays = new Map<string, (g: Gray | null) => void>();

async function analyze(urls: string[], booklets: Array<{ file: string }>) {
  const bytes: Array<ArrayBuffer | null> = [];
  for (const u of urls) bytes.push(await fetch(u).then((r) => r.arrayBuffer()));
  const reader = createReader(mupdf, (b: number) => {
    const a = bytes[b];
    bytes[b] = null; // mupdf en a fait sa copie : on rend la mémoire
    return a;
  });
  plan = createPlan(booklets.flatMap((_, b) => reader.listPages(b)), booklets);
  const publish = () => post({ type: "partial", index: plan!.partial() });
  publish();
  let last = Date.now();
  for (;;) {
    for (let i = 0; i < 4 && plan.scanning(); i++) plan.scanNext(reader.isInventory);
    const t = plan.take();
    if (!t && !plan.scanning()) break;
    if (t) {
      let value;
      if (t.kind === "image") {
        const { data, width, height } = reader.readImage(t.b, t.i);
        const rgba = new Uint8ClampedArray(width * height * 4);
        for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
          rgba[j] = data[i];
          rgba[j + 1] = data[i + 1];
          rgba[j + 2] = data[i + 2];
          rgba[j + 3] = 255;
        }
        post({ type: "image", b: t.b, n: t.i + 1, rgba: rgba.buffer, width, height }, [rgba.buffer]);
      } else value = t.kind === "parts" ? reader.readParts(t.b, t.i) : reader.readFeatures(t.b, t.i);
      plan.receive({ kind: t.kind, k: t.k, value });
    }
    if (Date.now() - last > 600) {
      last = Date.now();
      publish();
    }
    await pause(); // laisse passer « je lis telle page »
  }
  const { index, features } = plan.finish();
  const packed = packFeatures(features).buffer;
  post({ type: "done", index, features: packed }, [packed]);
}

self.onmessage = async (e: MessageEvent<Ask>) => {
  const m = e.data;
  if (m.type === "want") plan?.setWant(m.b, m.n);
  if (m.type === "gray") {
    grays.get(m.key)?.(m.gray);
    grays.delete(m.key);
  }
  if (m.type === "analyze")
    analyze(m.urls, m.booklets).catch((err) => post({ type: "error", error: String(err?.message ?? err) }));
  if (m.type === "locate") {
    try {
      const hits = await findPage(m.photo, unpackFeatures(m.features), (i) =>
        new Promise<Gray>((resolve, reject) => {
          const key = `${m.id}/${i}`;
          grays.set(key, (g) => (g ? resolve(g) : reject(new Error("page absente"))));
          post({ type: "needGray", key, i });
        })
      );
      post({ type: "located", hits });
    } catch (err) {
      post({ type: "error", error: String((err as Error)?.message ?? err) });
    }
  }
};
// mupdf se charge avant cette ligne : un message envoyé plus tôt serait perdu
post({ type: "ready" });
