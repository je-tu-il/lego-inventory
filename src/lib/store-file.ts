/** Où sont gardées les données de la famille sur l'ordinateur. (Téléphone : src/phone/store-file.ts) */
import { promises as fs } from "fs";
import path from "path";

const DATA_DIR = process.env.BRICKVAULT_DATA_DIR || path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "brickvault.json");

/** null = première utilisation. Un fichier illisible est une erreur, pas une première utilisation. */
export async function readData(): Promise<string | null> {
  try {
    return await fs.readFile(DATA_FILE, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function writeData(text: string) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  await fs.writeFile(tmp, text, "utf8");
  await fs.rename(tmp, DATA_FILE);
}
