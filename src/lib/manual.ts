/**
 * Notices LEGO officielles, sans IA :
 *  1. on trouve les PDF sur la page « instructions de montage » de lego.com
 *  2. on les télécharge (une seule fois par set, à la demande)
 *  3. scripts/manual-worker.mjs en tire les pages et la position de chaque pièce
 * Résultat gardé dans data/manuals/<set>/ ; les PDF sont supprimés après l'analyse.
 */
import { spawn } from "child_process";
import { createWriteStream, promises as fs } from "fs";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import sharp from "sharp";
import { findPage, type Features, type Gray } from "@/lib/page-match.mjs";
import { findElement } from "@/lib/rebrickable-dumps";
import type { LegoPart } from "@/types/lego";

const ROOT = path.join(process.env.BRICKVAULT_DATA_DIR || path.join(process.cwd(), "data"), "manuals");
const VERSION = 1;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) BrickVault";

export interface RawItem {
  el?: string;
  alt?: string[];
  q: number;
  box: number[];
  inv?: 1;
}
export interface RawPage { b: number; n: number; r: number; items: RawItem[]; wait?: 1 }
export interface ManualIndex {
  version: number;
  booklets: Array<{ file: string }>;
  pages: RawPage[];
  /** 0 à 1 tant que l'analyse continue ; absent quand tout est fini */
  progress?: number;
}

export type ManualState =
  | { status: "none" }
  | { status: "working"; step: "search" | "download" | "analyze" | "queue"; progress: number; mb?: number }
  | { status: "unavailable"; error: string }
  | { status: "ready" };

const g = globalThis as unknown as {
  __bvManuals?: Map<string, ManualState>;
  __bvManualIndex?: Map<string, ManualIndex>;
  __bvManualFeatures?: Map<string, Features[]>;
  __bvManualQueue?: Promise<unknown>;
};
const states = (g.__bvManuals ??= new Map());
const indexes = (g.__bvManualIndex ??= new Map());
const features = (g.__bvManualFeatures ??= new Map());

/** « 41230-1 » → « 41230 » ; null pour un set perso */
export function manualNumber(setNum: string): string | null {
  return /^(\d{3,7})(-\d+)?$/.exec(setNum.trim())?.[1] ?? null;
}

export function manualDir(num: string) {
  return path.join(ROOT, num);
}

export async function getManualIndex(num: string): Promise<ManualIndex | null> {
  const hit = indexes.get(num);
  if (hit) return hit;
  try {
    const idx = JSON.parse(await fs.readFile(path.join(manualDir(num), "index.json"), "utf8")) as ManualIndex;
    if (idx.version !== VERSION) return null;
    if (indexes.size > 12) indexes.delete(indexes.keys().next().value!);
    indexes.set(num, idx);
    return idx;
  } catch {
    return null;
  }
}

/** Notice en cours d'analyse : les pages déjà prêtes se lisent sans attendre la fin */
export async function getPartialManual(num: string): Promise<ManualIndex | null> {
  const s = states.get(num);
  if (s?.status !== "working" || s.step !== "analyze") return null;
  return fs
    .readFile(path.join(manualDir(num), "partial.json"), "utf8")
    .then((t) => JSON.parse(t) as ManualIndex)
    .catch(() => null);
}

/** Page demandée avant d'être prête : l'analyse la fait passer devant */
export async function waitForPage(num: string, b: number, n: number): Promise<Buffer | null> {
  const file = path.join(manualDir(num), `${b}-${n}.jpg`);
  const read = () => fs.readFile(file).catch(() => null);
  let page = await read();
  if (page || states.get(num)?.status !== "working") return page;
  await fs.writeFile(path.join(manualDir(num), "want.json"), JSON.stringify({ b, n })).catch(() => {});
  for (let i = 0; i < 60 && !page; i++) {
    await new Promise((r) => setTimeout(r, 200));
    page = await read();
  }
  return page;
}

export async function getManualState(num: string): Promise<ManualState> {
  const s = states.get(num);
  if (s?.status === "working") {
    return s;
  }
  if (await getManualIndex(num)) return { status: "ready" };
  return s ?? { status: "none" };
}

/** Lance la préparation si besoin (une notice à la fois) et rend la main tout de suite */
export async function startManual(num: string): Promise<ManualState> {
  const cur = await getManualState(num);
  if (cur.status === "ready" || cur.status === "working") return cur;
  const first: ManualState = { status: "working", step: "queue", progress: 0 };
  states.set(num, first);
  const run = () =>
    prepare(num).catch((err: Error) => {
      console.error(`Notice ${num}:`, err.message);
      states.set(num, {
        status: "unavailable",
        error: err instanceof NoManualError ? err.message : "La notice n'a pas pu être préparée. Réessayez.",
      });
    });
  g.__bvManualQueue = (g.__bvManualQueue || Promise.resolve()).then(run, run);
  return first;
}

class NoManualError extends Error {}

async function prepare(num: string) {
  states.set(num, { status: "working", step: "search", progress: 0 });
  const res = await fetch(`https://www.lego.com/en-gb/service/building-instructions/${num}`, {
    headers: { "User-Agent": UA, Accept: "text/html" },
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok && res.status !== 404) throw new Error(`lego.com ${res.status}`);
  const html = res.ok ? await res.text() : "";
  // uniquement les PDF de CE set, sur les serveurs de LEGO
  const urls = [
    ...new Set(
      Array.from(html.matchAll(/https:\/\/assets\.[a-z0-9.-]*\blego\.com\/pdf\/(\d+)\/\d+\.pdf/g))
        .filter((m) => m[1] === num)
        .map((m) => m[0])
    ),
  ].slice(0, 12);
  if (!urls.length) throw new NoManualError("LEGO ne propose pas de notice en ligne pour ce set.");

  const dir = manualDir(num);
  await fs.mkdir(dir, { recursive: true });
  // dans l'ordre des livrets, même si le deuxième finit de se télécharger avant
  const booklets = urls.map((u) => ({ file: path.basename(new URL(u).pathname) }));
  let total = 0;
  for (const u of urls) {
    const h = await fetch(u, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
    total += Number(h.headers.get("content-length")) || 0;
  }
  let got = 0;
  await Promise.all(urls.map(async (u) => {
    const file = path.basename(new URL(u).pathname);
    const dest = path.join(dir, file);
    const r = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15 * 60_000) });
    if (!r.ok || !r.body) throw new Error(`PDF ${r.status}`);
    const expected = Number(r.headers.get("content-length")) || 0;
    const body = Readable.fromWeb(r.body as import("stream/web").ReadableStream);
    body.on("data", (c: Buffer) => {
      got += c.length;
      states.set(num, { status: "working", step: "download", progress: total ? got / total : 0, mb: Math.round(total / 1e6) });
    });
    await pipeline(body, createWriteStream(dest));
    const size = (await fs.stat(dest)).size;
    if (expected && size !== expected) throw new Error(`PDF incomplet (${size}/${expected})`);
  }));
  await fs.writeFile(path.join(dir, "booklets.json"), JSON.stringify(booklets));
  for (const f of ["partial.json", "want.json"]) await fs.rm(path.join(dir, f), { force: true });

  states.set(num, { status: "working", step: "analyze", progress: 0 });
  await new Promise<void>((resolve, reject) => {
    const script = path.join(process.cwd(), "scripts", "manual-worker.mjs");
    const p = spawn(process.execPath, [script, dir], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    p.stderr.on("data", (d) => (err = (err + d).slice(-600)));
    p.on("error", reject);
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`analyse : ${err || code}`))));
  });
  await Promise.all([...booklets.map((b) => b.file), "partial.json", "want.json"].map((f) => fs.rm(path.join(dir, f), { force: true })));
  indexes.delete(num);
  features.delete(num);
  const idx = await getManualIndex(num);
  if (!idx?.pages.length) {
    await fs.rm(path.join(dir, "index.json"), { force: true });
    throw new Error("notice illisible");
  }
  states.set(num, { status: "ready" });
}

async function toGray(src: Buffer | string, width: number): Promise<Gray> {
  const { data, info } = await sharp(src)
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { g: new Uint8Array(data), w: info.width, h: info.height };
}

async function getFeatures(num: string): Promise<Features[]> {
  const hit = features.get(num);
  if (hit) return hit;
  const raw = await fs.readFile(path.join(manualDir(num), "features.bin"));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  const list: Features[] = [];
  for (let o = 0; o < buf.byteLength; ) {
    const n = new Int32Array(buf, o, 1)[0];
    list.push({ n, xy: new Float32Array(buf, o + 4, n * 2), d: new Int32Array(buf, o + 4 + n * 8, n * 8) });
    o += 4 + n * 40;
  }
  if (features.size > 5) features.delete(features.keys().next().value!);
  features.set(num, list);
  return list;
}

/** Photo du livret papier → pages les plus ressemblantes. Tout se passe sur ce PC, sans IA. */
export async function locatePage(num: string, idx: ManualIndex, photo: Buffer) {
  const file = (i: number) => path.join(manualDir(num), `${idx.pages[i].b}-${idx.pages[i].n}.jpg`);
  const hits = await findPage(await toGray(photo, 1600), await getFeatures(num), (i) => toGray(file(i), 640));
  return hits.map((h) => ({ b: idx.pages[h.i].b, n: idx.pages[h.i].n, sim: h.sim, cover: h.cover, inliers: h.inliers }));
}

/** Référence de moule sans variante ni décor : « 3069bpr0174 » → « 3069 » */
const baseRef = (p: string) => /^\d+/.exec(p)?.[0] ?? p;

/**
 * n° d'élément imprimé dans la notice → pièce(s) du set (clé « ref_couleur »).
 * Une seule clé = sûr ; plusieurs = à choisir ; aucune = pièce hors inventaire.
 */
export async function elementResolver(parts: LegoPart[], inventory: Array<{ el: string; q: number }>) {
  const key = (p: LegoPart) => `${p.partNum}_${p.colorId}`;
  const known = new Map<string, string[]>();
  const unknown: Array<{ el: string; q: number }> = [];
  for (const { el, q } of inventory) {
    if (known.has(el)) continue;
    const info = await findElement(el).catch(() => null);
    let hit = parts.find(
      (p) =>
        p.elementId === el ||
        p.elementIds?.includes(el) ||
        p.imgUrl.endsWith(`/${el}.jpg`) ||
        (info && p.partNum === info.partNum && p.colorId === info.colorId)
    );
    if (!hit && info) {
      // même pièce, autre variante de moule : acceptée seulement s'il n'y a pas d'ambiguïté
      const near = parts.filter((p) => p.colorId === info.colorId && baseRef(p.partNum) === baseRef(info.partNum));
      if (near.length === 1) hit = near[0];
    }
    if (hit) known.set(el, [key(hit)]);
    else unknown.push({ el, q });
  }
  // Numéros absents du catalogue : par élimination parmi les pièces du set que rien ne réclame,
  // en se servant de la quantité imprimée.
  const used = new Set([...known.values()].flat());
  const free = parts.filter((p) => !used.has(key(p)) && !/sticker/i.test(p.name));
  for (const u of unknown) {
    const same = free.filter((p) => p.quantity === u.q);
    const alone = same.length === 1 && unknown.filter((x) => x.q === u.q).length === 1;
    known.set(u.el, alone ? [key(same[0])] : (same.length ? same : free).slice(0, 8).map(key));
  }
  return async (el: string): Promise<string[]> => known.get(el) ?? [];
}
