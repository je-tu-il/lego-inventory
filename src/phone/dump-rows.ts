/**
 * Lecture du catalogue sur le téléphone : il est livré avec l'app (dossier catalog/), donc un set
 * s'ajoute sans Internet. « Mettre à jour le catalogue » en garde une version plus récente.
 */
import { gunzipSync, gzipSync, strFromU8, strToU8 } from "fflate";
import { parseCsvLine, type DumpName, type RowHint } from "@/lib/csv";
import { delAll, get, put } from "./db";
import { download } from "./net";
import { createSplitter, SHARDS, shardName, shardOf } from "./shards.mjs";

const SMALL: DumpName[] = ["sets", "colors", "parts", "elements", "inventories", "inventory_minifigs"];
const tick = () => new Promise((r) => setTimeout(r, 0));

let version: Promise<{ date: string; own: boolean }> | null = null;
/** Le plus récent des deux catalogues : celui de l'app ou celui téléchargé (daté une fois complet) */
export const catalogue = () =>
  (version ??= (async () => {
    const own = (await get<string>("catalog/date")) ?? "";
    const built = await fetch("catalog/date.txt").then((r) => (r.ok ? r.text() : "")).then((t) => t.trim());
    return own > built ? { date: own, own: true } : { date: built, own: false };
  })());

async function file(name: string): Promise<string> {
  const own = (await catalogue()).own && (await get<Uint8Array>(`catalog/${name}`));
  if (own) return strFromU8(gunzipSync(own));
  const r = await fetch(`catalog/${name}.bin`);
  if (!r.ok) throw new Error("Catalogue LEGO absent de l'app.");
  return strFromU8(gunzipSync(new Uint8Array(await r.arrayBuffer())));
}

export async function eachRow(
  name: DumpName,
  onRow: (cols: string[], rawLine: string) => boolean | void,
  filter?: (rawLine: string) => boolean,
  hint?: RowHint
): Promise<void> {
  let files: string[] = [name];
  if (name === "inventory_parts") {
    // Sans indication, il faudrait tout parcourir pour une simple image : on s'en passe
    if (!hint?.inventories) return;
    files = [...new Set(hint.inventories.map(shardOf))].map(shardName);
  }
  for (const f of files) {
    const text = await file(f);
    let pos = text.indexOf("\n") + 1;
    for (let n = 0; pos > 0 && pos < text.length; n++) {
      let end = text.indexOf("\n", pos);
      if (end < 0) end = text.length;
      const line = text.slice(pos, text[end - 1] === "\r" ? end - 1 : end);
      pos = end + 1;
      if (n % 20000 === 19999) await tick();
      if (line && (!filter || filter(line)) && onRow(parseCsvLine(line), line) === false) return;
    }
  }
}

/** Télécharge le catalogue du jour chez Rebrickable et le range comme celui de l'app */
export async function updateCatalogue(say: (text: string) => void) {
  const base = "https://cdn.rebrickable.com/media/downloads/";
  const fetchOne = async (n: DumpName) => {
    const r = await download(`${base}${n}.csv.gz`, { timeout: 180_000 });
    if (!r.ok) throw new Error(`Catalogue indisponible (${r.status}). Réessayez plus tard.`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const ready: Array<[string, Uint8Array]> = [];
  for (const [i, n] of SMALL.entries()) {
    say(`Téléchargement ${i + 1} sur ${SMALL.length + 1}…`);
    ready.push([n, await fetchOne(n)]);
  }
  say(`Téléchargement ${SMALL.length + 1} sur ${SMALL.length + 1}…`);
  const big = await fetchOne("inventory_parts");
  say("Rangement…");
  await tick();
  const bytes = gunzipSync(big);
  const split = createSplitter();
  const decoder = new TextDecoder();
  for (let o = 0; o < bytes.length; o += 1 << 21) {
    split.push(decoder.decode(bytes.subarray(o, o + (1 << 21)), { stream: true }));
    await tick();
  }
  const shards = split.end();
  if (shards.length !== SHARDS || shards.every((s) => s.length < 100)) throw new Error("Catalogue reçu illisible.");
  await delAll("catalog/");
  for (const [n, b] of ready) await put(`catalog/${n}`, b);
  for (const [i, text] of shards.entries()) {
    await put(`catalog/${shardName(i)}`, gzipSync(strToU8(text), { level: 3 }));
    if (i % 16 === 0) say(`Rangement ${Math.round((i / SHARDS) * 100)} %`);
  }
  // En dernier : tant que la date n'y est pas, c'est le catalogue de l'app qui sert
  await put("catalog/date", new Date().toISOString().slice(0, 10));
}
