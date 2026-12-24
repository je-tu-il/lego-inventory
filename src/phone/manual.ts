/** Notices officielles, téléchargées et lues par le téléphone lui-même. (Ordinateur : src/lib/manual.ts) */
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import type { ManualIndex, ManualState } from "@/lib/manual";
import type { Gray } from "@/lib/page-match.mjs";
import { VERSION } from "@/lib/manual-core.mjs";
import { delAll, get, put } from "./db";
import { download } from "./net";

export type { ManualIndex, ManualState };

const states = new Map<string, ManualState>();
const partials = new Map<string, ManualIndex>();
let current: { num: string; worker: Worker } | null = null;
let queue: Promise<unknown> = Promise.resolve();
/** Le lecteur annonce quand il est prêt à recevoir du travail */
async function newWorker() {
  const w = new Worker(new URL("./manual-worker.ts", import.meta.url), { type: "module" });
  await new Promise<void>((resolve, reject) => {
    w.onmessage = () => resolve();
    w.onerror = (e) => reject(new Error(e.message || "lecteur de livrets indisponible"));
  });
  return w;
}

export function manualNumber(setNum: string): string | null {
  return /^(\d{3,7})(-\d+)?$/.exec(setNum.trim())?.[1] ?? null;
}

export async function getManualIndex(num: string): Promise<ManualIndex | null> {
  const idx = await get<ManualIndex>(`manual/${num}/index`);
  return idx?.version === VERSION ? idx : null;
}
export async function getPartialManual(num: string) {
  return partials.get(num) ?? null;
}
export async function getManualState(num: string): Promise<ManualState> {
  const s = states.get(num);
  if (s?.status === "working") return s;
  if (await getManualIndex(num)) return { status: "ready" };
  return s ?? { status: "none" };
}

export async function waitForPage(num: string, b: number, n: number): Promise<Blob | null> {
  const read = () => get<Blob>(`manual/${num}/${b}-${n}`);
  let page = await read();
  if (page || states.get(num)?.status !== "working") return page ?? null;
  if (current?.num === num) current.worker.postMessage({ type: "want", b, n });
  for (let i = 0; i < 60 && !page; i++) {
    await new Promise((r) => setTimeout(r, 200));
    page = await read();
  }
  return page ?? null;
}

export async function startManual(num: string): Promise<ManualState> {
  const cur = await getManualState(num);
  if (cur.status === "ready" || cur.status === "working") return cur;
  const first: ManualState = { status: "working", step: "queue", progress: 0 };
  states.set(num, first);
  const run = () =>
    prepare(num).catch((err: Error) => {
      partials.delete(num);
      states.set(num, {
        status: "unavailable",
        error: err instanceof NoManualError ? err.message : "Le livret n'a pas pu être préparé. Vérifiez la connexion Internet puis rouvrez-le.",
      });
      console.error("Notice", num, err.message);
    });
  queue = queue.then(run, run);
  return first;
}

class NoManualError extends Error {}

async function prepare(num: string) {
  states.set(num, { status: "working", step: "search", progress: 0 });
  const res = await download(`https://www.lego.com/en-gb/service/building-instructions/${num}`, { timeout: 40_000 });
  if (!res.ok && res.status !== 404) throw new Error(`lego.com ${res.status}`);
  const html = res.ok ? await res.text() : "";
  const pdfs = [
    ...new Set(
      Array.from(html.matchAll(/https:\/\/assets\.[a-z0-9.-]*\blego\.com\/pdf\/(\d+)\/\d+\.pdf/g))
        .filter((m) => m[1] === num)
        .map((m) => m[0])
    ),
  ].slice(0, 12);
  if (!pdfs.length) throw new NoManualError("LEGO ne propose pas de notice en ligne pour ce set.");

  const files: Array<{ url: string; free: () => void }> = [];
  try {
    for (const [i, u] of pdfs.entries())
      files.push(
        await fetchPdf(u, (part, mb) =>
          states.set(num, { status: "working", step: "download", progress: (i + part) / pdfs.length, mb })
        )
      );
    states.set(num, { status: "working", step: "analyze", progress: 0 });
    await delAll(`manual/${num}/`);
    await analyze(num, files.map((f) => f.url), pdfs.map((u) => ({ file: u.split("/").pop()! })));
    states.set(num, { status: "ready" });
  } finally {
    files.forEach((f) => f.free());
  }
}

/** Un livret pèse jusqu'à 100 Mo : dans l'app il va droit dans un fichier, sans remplir la mémoire */
async function fetchPdf(url: string, progress: (part: number, mb?: number) => void) {
  if (Capacitor.isNativePlatform()) {
    const path = `notice-${url.split("/").pop()}`;
    const listener = await Filesystem.addListener("progress", (p) => {
      if (p.url === url && p.contentLength) progress(p.bytes / p.contentLength, Math.round(p.contentLength / 1e6));
    });
    const free = () => void Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => undefined);
    try {
      await Filesystem.downloadFile({ url, path, directory: Directory.Cache, progress: true });
      const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
      return { url: Capacitor.convertFileSrc(uri), free };
    } catch (err) {
      free();
      throw err;
    } finally {
      await listener.remove();
    }
  }
  progress(0);
  const r = await download(url, { timeout: 15 * 60_000 });
  if (!r.ok) throw new Error(`PDF ${r.status}`);
  const src = URL.createObjectURL(await r.blob());
  return { url: src, free: () => URL.revokeObjectURL(src) };
}

async function analyze(num: string, urls: string[], booklets: Array<{ file: string }>) {
  const worker = await newWorker();
  current = { num, worker };
  const canvas = document.createElement("canvas");
  let saving: Promise<unknown> = Promise.resolve();
  try {
    await new Promise<void>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || "lecture interrompue"));
      worker.onmessage = ({ data: m }) => {
        if (m.type === "error") reject(new Error(m.error));
        if (m.type === "partial") partials.set(num, m.index);
        if (m.type === "image") {
          saving = saving.then(async () => {
            canvas.width = m.width;
            canvas.height = m.height;
            canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(m.rgba), m.width, m.height), 0, 0);
            const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.78));
            if (!jpeg) throw new Error("image illisible");
            await put(`manual/${num}/${m.b}-${m.n}`, jpeg);
          });
          saving.catch(reject);
        }
        if (m.type === "done")
          saving
            .then(() => put(`manual/${num}/features`, m.features))
            // L'index en dernier : sa présence veut dire que tout le livret est là
            .then(() => put(`manual/${num}/index`, m.index))
            .then(() => resolve(), reject);
      };
      worker.postMessage({ type: "analyze", urls, booklets });
    });
  } finally {
    worker.terminate();
    current = null;
    partials.delete(num);
  }
}

async function toGray(image: Blob, width: number): Promise<Gray> {
  const bmp = await createImageBitmap(image);
  const w = Math.min(width, bmp.width);
  const h = Math.max(1, Math.round((bmp.height * w) / bmp.width));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 54 + d[i + 1] * 183 + d[i + 2] * 19) >> 8;
  return { g, w, h };
}

/** Photo du livret papier → pages les plus ressemblantes. Rien ne sort du téléphone. */
export async function locatePage(num: string, idx: ManualIndex, photo: Uint8Array) {
  const features = await get<ArrayBuffer>(`manual/${num}/features`);
  if (!features) throw new Error("repères absents");
  const gray = await toGray(new Blob([photo as BlobPart]), 1600);
  const worker = await newWorker();
  try {
    const hits = await new Promise<Array<{ i: number; sim: number; cover: number; inliers: number }>>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = async ({ data: m }) => {
        if (m.type === "located") resolve(m.hits);
        if (m.type === "error") reject(new Error(m.error));
        if (m.type === "needGray") {
          const p = idx.pages[m.i];
          const blob = await get<Blob>(`manual/${num}/${p.b}-${p.n}`).catch(() => undefined);
          worker.postMessage({ type: "gray", key: m.key, gray: blob ? await toGray(blob, 640).catch(() => null) : null });
        }
      };
      worker.postMessage({ type: "locate", id: 1, photo: gray, features });
    });
    return hits.map((h) => ({ b: idx.pages[h.i].b, n: idx.pages[h.i].n, sim: h.sim, cover: h.cover, inliers: h.inliers }));
  } finally {
    worker.terminate();
  }
}
