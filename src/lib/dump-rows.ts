/**
 * Lecture du catalogue sur l'ordinateur : les fichiers sont téléchargés une fois, gardés dans le
 * dossier temporaire et rafraîchis tous les 7 jours. (Téléphone : src/phone/dump-rows.ts)
 */
import { createReadStream, createWriteStream, promises as fs } from "fs";
import { createGunzip } from "zlib";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import os from "os";
import path from "path";
import { parseCsvLine, type DumpName, type RowHint } from "@/lib/csv";

const BASE_URL = "https://cdn.rebrickable.com/media/downloads/";
const CACHE_DIR = path.join(os.tmpdir(), "brickvault-rebrickable");
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const downloads = new Map<DumpName, Promise<string>>();

async function ensureDump(name: DumpName): Promise<string> {
  const file = path.join(CACHE_DIR, `${name}.csv.gz`);
  try {
    const st = await fs.stat(file);
    if (Date.now() - st.mtimeMs < MAX_AGE_MS && st.size > 0) return file;
  } catch {
    // pas encore téléchargé
  }

  let pending = downloads.get(name);
  if (!pending) {
    pending = (async () => {
      await fs.mkdir(CACHE_DIR, { recursive: true });
      const res = await fetch(`${BASE_URL}${name}.csv.gz`, { cache: "no-store" });
      if (!res.ok || !res.body) {
        throw new Error(`Téléchargement ${name}.csv.gz impossible (${res.status})`);
      }
      const tmp = `${file}.${process.pid}.${Date.now()}.part`;
      await pipeline(
        Readable.fromWeb(res.body as import("stream/web").ReadableStream),
        createWriteStream(tmp)
      );
      await fs.rename(tmp, file);
      return file;
    })().finally(() => downloads.delete(name));
    downloads.set(name, pending);
  }
  return pending;
}

/**
 * Parcourt un CSV ligne par ligne (en-tête ignoré). `filter` (optionnel) reçoit
 * la ligne brute et évite le découpage des lignes inutiles. Retourner `false`
 * depuis `onRow` arrête la lecture.
 */
export async function eachRow(
  name: DumpName,
  onRow: (cols: string[], rawLine: string) => boolean | void,
  filter?: (rawLine: string) => boolean,
  _hint?: RowHint
): Promise<void> {
  const file = await ensureDump(name);
  const input = createReadStream(file, { highWaterMark: 1 << 20 }).pipe(
    createGunzip({ chunkSize: 1 << 20 })
  );
  input.setEncoding("utf8");
  let rest = "";
  let header = true;
  let stopped = false;
  try {
    for await (const chunk of input as AsyncIterable<string>) {
      const text = rest + chunk;
      let pos = 0;
      let nl: number;
      while ((nl = text.indexOf("\n", pos)) !== -1) {
        let line = text.slice(pos, nl);
        pos = nl + 1;
        if (header) {
          header = false;
          continue;
        }
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (!line || (filter && !filter(line))) continue;
        if (onRow(parseCsvLine(line), line) === false) {
          stopped = true;
          break;
        }
      }
      if (stopped) break;
      rest = text.slice(pos);
    }
    if (!stopped && rest && !header && (!filter || filter(rest))) {
      onRow(parseCsvLine(rest), rest);
    }
  } finally {
    input.destroy();
  }
}

