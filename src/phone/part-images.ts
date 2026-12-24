/** Images des pièces sur le téléphone, avec le canvas du navigateur. (Ordinateur : src/lib/part-images.ts) */
import type { LegoPart } from "@/types/lego";
import { imageBlob } from "./images";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  return { c, g };
}
async function drawFit(g: CanvasRenderingContext2D, image: Uint8Array, x: number, y: number, size: number) {
  const bmp = await createImageBitmap(new Blob([image as BlobPart]));
  const k = Math.min(size / bmp.width, size / bmp.height);
  const w = bmp.width * k;
  const h = bmp.height * k;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, x + (size - w) / 2, y + (size - h) / 2, w, h);
  bmp.close();
}

export async function thumbnail(image: Uint8Array, n: number): Promise<Uint8Array> {
  const { g } = canvas(n, n);
  await drawFit(g, image, 0, 0, n);
  const d = g.getImageData(0, 0, n, n).data;
  const out = new Uint8Array(n * n * 3);
  for (let i = 0; i < n * n; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = d[i * 4 + k];
  return out;
}

export async function partImage(url: string): Promise<Uint8Array | null> {
  const b = await imageBlob(url);
  return b && new Uint8Array(await b.arrayBuffer());
}

export async function contactSheet(parts: LegoPart[], cols: number, cell: number): Promise<string> {
  const { c, g } = canvas(cols * cell, Math.ceil(parts.length / cols) * cell);
  for (const [i, p] of parts.entries()) {
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    const img = p.imgUrl ? await partImage(p.imgUrl) : null;
    if (img) await drawFit(g, img, x + 4, y + 4, cell - 8).catch(() => undefined);
    g.strokeStyle = "#bbb";
    g.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    g.fillStyle = "#ff0";
    g.fillRect(x, y, 26, 19);
    g.fillStyle = "#000";
    g.font = "bold 16px Arial, sans-serif";
    g.fillText(String(i), x + 3, y + 15);
  }
  return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}
