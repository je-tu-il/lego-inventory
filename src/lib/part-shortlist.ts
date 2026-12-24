/**
 * Tri local avant l'IA : la couleur de la pièce photographiée élimine la plupart des pièces du set,
 * puis les restantes sont réunies dans UNE planche d'images numérotées (part-images.ts).
 */
import type { LegoPart } from "@/types/lego";
import { partImage, thumbnail } from "@/lib/part-images";

type Lab = [number, number, number];
function lab(r: number, g: number, b: number): Lab {
  const f = (v: number) => ((v /= 255) > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
  const [R, G, B] = [f(r), f(g), f(b)];
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = h((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505);
  const y = h(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = h((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** L'éclairage change surtout la clarté : elle compte moins que la teinte */
const gap = (a: Lab, b: Lab) => Math.hypot((a[0] - b[0]) * 0.45, a[1] - b[1], a[2] - b[2]);

type Palette = Array<{ c: Lab; w: number }>;

/**
 * Couleurs de l'objet au centre de l'image (le bord = le fond), avec leur importance.
 * Les ombres et les traits noirs des dessins comptent moins que les vraies couleurs.
 */
export async function palette(image: Buffer): Promise<Palette> {
  const N = 72;
  const data = await thumbnail(image, N);
  const px: Lab[] = [];
  for (let i = 0; i < N * N; i++) px.push(lab(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]));
  const border: Lab[] = [];
  for (let i = 0; i < N; i++) for (const e of [1, N - 2]) border.push(px[e * N + i], px[i * N + e]);
  const med = (k: number) => border.map((c) => c[k]).sort((a, b) => a - b)[border.length >> 1];
  const bg: Lab = [med(0), med(1), med(2)];
  const bins: Palette = [];
  for (let y = 3; y < N - 3; y++)
    for (let x = 3; x < N - 3; x++) {
      const c = px[y * N + x];
      if (gap(c, bg) < 9) continue;
      const w = Math.exp(-((x - N / 2) ** 2 + (y - N / 2) ** 2) / (2 * 20 ** 2)) * (1 + Math.min(2, Math.hypot(c[1], c[2]) / 20));
      const bin = bins.find((b) => gap(b.c, c) < 9);
      if (bin) {
        bin.w += w;
        for (let k = 0; k < 3; k++) bin.c[k] += ((c[k] - bin.c[k]) * w) / bin.w;
      } else bins.push({ c: [...c], w });
    }
  const sum = bins.reduce((a, b) => a + b.w, 0);
  if (sum < 20) return [];
  return bins
    .sort((a, b) => b.w - a.w)
    .slice(0, 5)
    .filter((b) => b.w > sum * 0.06)
    .map((b) => ({ c: b.c, w: b.w / sum }));
}

const palettes = new Map<string, Promise<Palette>>();
function partPalette(p: LegoPart): Promise<Palette> {
  const n = parseInt(p.colorRgb, 16) || 0;
  const flat: Palette = [{ c: lab(n >> 16, (n >> 8) & 255, n & 255), w: 1 }];
  let hit = palettes.get(p.imgUrl);
  if (!hit) {
    hit = (p.imgUrl ? partImage(p.imgUrl) : Promise.resolve(null)).then(
      async (b) => (b && (await palette(b).catch(() => []))) || [],
      () => []
    );
    palettes.set(p.imgUrl, hit);
  }
  return hit.then((x) => (x.length ? [...x.map((b) => ({ ...b })), { c: flat[0].c, w: 0.3 }] : flat));
}

/** Garde les pièces du set dont les couleurs expliquent le mieux celles de la photo */
export async function shortlist(parts: LegoPart[], photo: Palette, max: number): Promise<LegoPart[]> {
  if (parts.length <= max || !photo.length) return parts.slice(0, max);
  const scored = await Promise.all(
    parts.map(async (p) => {
      const ref = await partPalette(p);
      let s = 0;
      for (const a of photo) s += a.w * Math.min(40, ...ref.map((b) => gap(a.c, b.c) + (b.w < 0.15 ? 4 : 0)));
      return { p, s };
    })
  );
  return scored.sort((a, b) => a.s - b.s).slice(0, max).map((x) => x.p);
}
