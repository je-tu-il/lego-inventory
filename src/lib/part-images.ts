/** Images des pièces sur l'ordinateur. (Téléphone : src/phone/part-images.ts) */
import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import sharp from "sharp";
import type { LegoPart } from "@/types/lego";

const CACHE = path.join(process.env.BRICKVAULT_DATA_DIR || path.join(process.cwd(), "data"), "part-images");

/** L'image entière dans un carré de n points, sur fond blanc : n × n × RVB */
export async function thumbnail(image: Uint8Array, n: number): Promise<Uint8Array> {
  return sharp(image)
    .rotate()
    .flatten({ background: "#fff" })
    .resize(n, n, { fit: "contain", background: "#fff" })
    .toColourspace("srgb")
    .raw()
    .toBuffer();
}

export async function partImage(url: string): Promise<Buffer | null> {
  if (!/^https:\/\/(cdn\.)?rebrickable\.com\//.test(url)) return null;
  const file = path.join(CACHE, createHash("sha1").update(url).digest("hex"));
  try {
    return await fs.readFile(file);
  } catch {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      await fs.mkdir(CACHE, { recursive: true });
      await fs.writeFile(file, buf);
      return buf;
    } catch {
      return null;
    }
  }
}

export async function contactSheet(parts: LegoPart[], cols: number, cell: number): Promise<string> {
  const rows = Math.ceil(parts.length / cols);
  const layers = await Promise.all(
    parts.map(async (p, i) => {
      const left = (i % cols) * cell;
      const top = Math.floor(i / cols) * cell;
      const img = p.imgUrl ? await partImage(p.imgUrl) : null;
      const pic = img ? await sharp(img).resize(cell - 8, cell - 8, { fit: "contain", background: "#fff" }).toBuffer().catch(() => null) : null;
      const label = `<svg width="${cell}" height="${cell}"><rect x="0.5" y="0.5" width="${cell - 1}" height="${cell - 1}" fill="none" stroke="#bbb"/><rect width="26" height="19" fill="#ff0"/><text x="3" y="15" font-family="Arial" font-weight="bold" font-size="16">${i}</text></svg>`;
      return [...(pic ? [{ input: pic, left: left + 4, top: top + 4 }] : []), { input: Buffer.from(label), left, top }];
    })
  );
  return sharp({ create: { width: cols * cell, height: rows * cell, channels: 3, background: "#fff" } })
    .composite(layers.flat())
    .jpeg({ quality: 85 })
    .toBuffer()
    .then((b) => b.toString("base64"));
}
