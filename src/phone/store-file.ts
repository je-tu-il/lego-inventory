/** Les données de la famille sur le téléphone : un fichier dans le dossier privé de l'app */
import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { get, put } from "./db";

const NAME = "brickvault.json";
const SPARE = "brickvault.avant.json";
const read = (path: string) =>
  Filesystem.readFile({ path, directory: Directory.Data, encoding: Encoding.UTF8 }).then((r) => String(r.data));
const valid = (t: string) => {
  JSON.parse(t);
  return t;
};

export async function readData(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return (await get<string>("data")) ?? null;
  const names = (await Filesystem.readdir({ path: "", directory: Directory.Data })).files.map((f) => f.name);
  if (names.includes(NAME)) {
    try {
      return valid(await read(NAME));
    } catch (err) {
      if (!names.includes(SPARE)) throw err;
    }
  }
  return names.includes(SPARE) ? valid(await read(SPARE)) : null;
}

let saves: Promise<unknown> = Promise.resolve();
/** Le fichier précédent est gardé : une écriture coupée ne fait rien perdre */
export function writeData(text: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return put("data", text);
  const save = async () => {
    const dir = Directory.Data;
    const names = (await Filesystem.readdir({ path: "", directory: dir })).files.map((f) => f.name);
    if (names.includes(NAME)) {
      const old = await read(NAME).then(valid).catch(() => null);
      if (old) await Filesystem.writeFile({ path: SPARE, directory: dir, encoding: Encoding.UTF8, data: old });
    }
    await Filesystem.writeFile({ path: NAME, directory: dir, encoding: Encoding.UTF8, data: text });
  };
  const next = saves.then(save, save);
  saves = next.catch(() => undefined);
  return next;
}
