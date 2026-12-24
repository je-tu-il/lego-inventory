/** Images des sets et des pièces : gardées sur le téléphone après le premier affichage */
import { get, put } from "./db";
import { waitForPage } from "./manual";
import { download } from "./net";

export const LOCAL = true;
const ALLOWED = /^https:\/\/(cdn\.)?rebrickable\.com\//;
const urls = new Map<string, Promise<string | null>>();
const waiting: Array<() => void> = [];
let active = 0;
async function turn<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 6) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

export async function imageBlob(url: string): Promise<Blob | null> {
  if (!ALLOWED.test(url)) return null;
  const have = await get<Blob>(`img/${url}`).catch(() => undefined);
  if (have) return have;
  return turn(async () => {
    const r = await download(url, { timeout: 15_000 }).catch(() => null);
    if (!r?.ok || !/^image\//.test(r.headers.get("content-type") ?? "image/jpeg")) return null;
    const blob = await r.blob();
    await put(`img/${url}`, blob).catch(() => undefined);
    return blob;
  });
}

export function imageSrc(url: string): Promise<string | null> {
  if (!ALLOWED.test(url)) return Promise.resolve(url);
  let p = urls.get(url);
  if (!p) {
    p = imageBlob(url).then((b) => {
      if (!b) urls.delete(url); // réessayer quand Internet sera revenu
      return b && URL.createObjectURL(b);
    });
    urls.set(url, p);
  }
  return p;
}

/** D'avance, pour voir ses pièces même sans Internet */
export async function keepImages(list: string[]) {
  await Promise.all([...new Set(list)].filter(Boolean).map((u) => imageBlob(u).catch(() => null)));
}

/** Page de livret : pas d'adresse web sur le téléphone, on lit le fichier gardé */
export async function pageSrc(num: string, b: number, n: number): Promise<string | null> {
  const page = await waitForPage(num, b, n);
  return page && URL.createObjectURL(page);
}
