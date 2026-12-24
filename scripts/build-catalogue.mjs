/**
 * Prépare le catalogue LEGO livré avec l'app du téléphone :
 *   node scripts/build-catalogue.mjs <dossier de sortie> [dossier des .csv.gz déjà téléchargés]
 * Source : exports publics de Rebrickable (https://rebrickable.com/downloads/).
 */
import fs from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { createSplitter, shardName } from "../src/phone/shards.mjs";

const [out, from] = process.argv.slice(2);
if (!out) throw new Error("Dossier de sortie manquant");
fs.mkdirSync(out, { recursive: true });
const load = async (name) => {
  if (from) return fs.readFileSync(path.join(from, `${name}.csv.gz`));
  const r = await fetch(`https://cdn.rebrickable.com/media/downloads/${name}.csv.gz`);
  if (!r.ok) throw new Error(`${name} : ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};
// « .bin » : Android retire l'extension .gz des fichiers livrés avec une app
let total = 0;
const save = (name, text) => {
  const b = gzipSync(text, { level: 9 });
  total += b.length;
  fs.writeFileSync(path.join(out, `${name}.bin`), b);
};
for (const n of ["sets", "colors", "parts", "elements", "inventories", "inventory_minifigs"]) {
  const text = gunzipSync(await load(n));
  if (text.length < 1000) throw new Error(`${n} : fichier vide`);
  save(n, text);
}
const split = createSplitter();
const bytes = gunzipSync(await load("inventory_parts"));
const decoder = new TextDecoder();
for (let o = 0; o < bytes.length; o += 1 << 22) split.push(decoder.decode(bytes.subarray(o, o + (1 << 22)), { stream: true }));
split.end().forEach((text, i) => save(shardName(i), text));
fs.writeFileSync(path.join(out, "date.txt"), new Date().toISOString().slice(0, 10));
console.log(`Catalogue : ${(total / 1e6).toFixed(1)} Mo`);
