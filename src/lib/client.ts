"use client";

import type { LegoPart, LegoSet } from "@/types/lego";

export interface Profile {
  id: string;
  name: string;
  color: string;
}

export interface SetCheck {
  status: "complete" | "incomplete";
  at: string;
  by: string;
}

export interface SetSummary extends Omit<LegoSet, "parts"> {
  id: string;
  ownerId: string;
  updatedAt: string;
  partsCount: number;
  missing: LegoPart[];
  check?: SetCheck;
}

export interface FullSet extends LegoSet {
  id: string;
  ownerId: string;
  check?: SetCheck;
}

export type SetStatus = "todo" | "complete" | "incomplete";

export function setStatus(s: { check?: SetCheck }): SetStatus {
  return s.check?.status ?? "todo";
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  ms: number;
  model: string;
}

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.json !== undefined ? { "Content-Type": "application/json" } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Erreur ${res.status}`);
  return data as T;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function drawToJpeg(src: CanvasImageSource, w: number, h: number, maxDim: number, quality: number) {
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")!.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

/**
 * Réduit une photo avant l'envoi à l'IA : une photo de téléphone (12 Mpx) coûte
 * ~10x plus de tokens et est bien plus lente à envoyer, sans gain de précision.
 */
export async function fileToJpeg(file: File, maxDim: number, quality = 0.82): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    return drawToJpeg(img, img.naturalWidth, img.naturalHeight, maxDim, quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function videoToJpeg(video: HTMLVideoElement, maxDim: number, quality = 0.8): string {
  return drawToJpeg(video, video.videoWidth, video.videoHeight, maxDim, quality);
}

/** Petite empreinte de l'image (pour ne pas ré-analyser une vue qui n'a pas bougé) */
export function videoFingerprint(video: HTMLVideoElement): Uint8ClampedArray | null {
  if (!video.videoWidth) return null;
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 18;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0, 32, 18);
  return ctx.getImageData(0, 0, 32, 18).data;
}

export function fingerprintDiff(a: Uint8ClampedArray | null, b: Uint8ClampedArray | null): number {
  if (!a || !b || a.length !== b.length) return 255;
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  }
  return sum / ((a.length / 4) * 3);
}

export function normalize(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function partMatches(p: LegoPart, q: string): boolean {
  const n = normalize(q.trim());
  if (!n) return true;
  if (/^\d{5,8}$/.test(n)) {
    // Numéro d'élément LEGO (magazines / notices) ou référence
    if (p.elementId === n || p.elementIds?.includes(n)) return true;
  }
  return (
    p.partNum.toLowerCase().includes(n) ||
    normalize(p.name).includes(n) ||
    normalize(p.colorName).includes(n)
  );
}

export function formatUsage(u?: AiUsage | null) {
  if (!u) return "";
  return `${(u.inputTokens + u.outputTokens).toLocaleString("fr-FR")} tokens · ${(u.ms / 1000).toFixed(1)} s`;
}

// ---------------------------------------------------------------------------
// Images pour la recherche dans un tas

/** Charge une photo dans un canvas (garde une bonne résolution pour les zooms) */
export async function fileToCanvas(file: File, maxDim = 3072): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    return drawToCanvas(img, img.naturalWidth, img.naturalHeight, maxDim);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Fige l'image actuelle de la caméra en pleine résolution */
export function videoToCanvas(video: HTMLVideoElement): HTMLCanvasElement {
  return drawToCanvas(video, video.videoWidth, video.videoHeight, 4096);
}

function drawToCanvas(src: CanvasImageSource, w: number, h: number, maxDim: number) {
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export function canvasToJpeg(c: HTMLCanvasElement, maxDim: number, quality = 0.82) {
  return drawToJpeg(c, c.width, c.height, maxDim, quality);
}

/** Zone [y0, x0, y1, x1] en fractions 0-1 */
export type Rect01 = [number, number, number, number];

/** Agrandit une boîte (0-1000) en zone de zoom carrée, assez large pour voir le contexte */
export function zoomRect(box: number[], canvas: HTMLCanvasElement): Rect01 {
  const [y0, x0, y1, x1] = box.map((v) => v / 1000);
  const W = canvas.width;
  const H = canvas.height;
  const cx = ((x0 + x1) / 2) * W;
  const cy = ((y0 + y1) / 2) * H;
  const side = Math.min(Math.max(W, H), Math.max((x1 - x0) * W * 2.4, (y1 - y0) * H * 2.4, Math.min(W, H) * 0.22));
  const half = side / 2;
  const left = Math.max(0, Math.min(W - side, cx - half));
  const top = Math.max(0, Math.min(H - side, cy - half));
  return [
    Math.max(0, top / H),
    Math.max(0, left / W),
    Math.min(1, (top + side) / H),
    Math.min(1, (left + side) / W),
  ];
}

export function cropToJpeg(c: HTMLCanvasElement, r: Rect01, maxDim = 640, quality = 0.85) {
  const sx = r[1] * c.width;
  const sy = r[0] * c.height;
  const sw = (r[3] - r[1]) * c.width;
  const sh = (r[2] - r[0]) * c.height;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(sw * scale));
  out.height = Math.max(1, Math.round(sh * scale));
  out.getContext("2d")!.drawImage(c, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL("image/jpeg", quality);
}

/** Boîte (0-1000) relative à une zone de zoom → boîte (0-1000) dans l'image entière */
export function unzoomBox(box: number[], r: Rect01): number[] {
  const h = r[2] - r[0];
  const w = r[3] - r[1];
  return [
    (r[0] + (box[0] / 1000) * h) * 1000,
    (r[1] + (box[1] / 1000) * w) * 1000,
    (r[0] + (box[2] / 1000) * h) * 1000,
    (r[1] + (box[3] / 1000) * w) * 1000,
  ];
}

// ---------------------------------------------------------------------------
// Suivi local (sans IA, donc gratuit) d'une pièce trouvée pendant qu'on bouge le téléphone

const TRACK_W = 320;

function grayFrame(src: CanvasImageSource, w: number, h: number) {
  const tw = TRACK_W;
  const th = Math.max(1, Math.round((h / w) * tw));
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, tw, th);
  const d = ctx.getImageData(0, 0, tw, th).data;
  const g = new Uint8Array(tw * th);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
  return { g, w: tw, h: th };
}

export interface Tracker {
  /** boîte actuelle 0-1000 */
  box: number[];
  lost: boolean;
  update(video: HTMLVideoElement): void;
}

/**
 * Suivi par comparaison de motif : on mémorise l'apparence de la pièce (+ un peu autour)
 * et on la recherche à chaque image autour de sa dernière position.
 */
export function createTracker(frame: HTMLCanvasElement, box: number[]): Tracker {
  const f = grayFrame(frame, frame.width, frame.height);
  // motif = la boîte agrandie de 30 % (le contour aide à s'accrocher)
  const bw = ((box[3] - box[1]) / 1000) * f.w;
  const bh = ((box[2] - box[0]) / 1000) * f.h;
  const pw = Math.max(10, Math.min(90, Math.round(bw * 1.3)));
  const ph = Math.max(10, Math.min(90, Math.round(bh * 1.3)));
  let cx = ((box[1] + box[3]) / 2000) * f.w;
  let cy = ((box[0] + box[2]) / 2000) * f.h;
  const ox = Math.round(cx - pw / 2);
  const oy = Math.round(cy - ph / 2);
  const step = Math.max(1, Math.round(Math.max(pw, ph) / 22));
  const tpl: number[] = [];
  const idx: number[] = [];
  let mean = 0;
  for (let y = 0; y < ph; y += step) {
    for (let x = 0; x < pw; x += step) {
      const X = Math.min(f.w - 1, Math.max(0, ox + x));
      const Y = Math.min(f.h - 1, Math.max(0, oy + y));
      tpl.push(f.g[Y * f.w + X]);
      idx.push(y * 10000 + x);
      mean += f.g[Y * f.w + X];
    }
  }
  mean /= tpl.length;
  const tplC = tpl.map((v) => v - mean); // centré : résiste aux changements de luminosité
  const halfBoxW = (box[3] - box[1]) / 2;
  const halfBoxH = (box[2] - box[0]) / 2;
  let misses = 0;

  const t: Tracker = {
    box: [...box],
    lost: false,
    update(video) {
      if (!video.videoWidth) return;
      const fr = grayFrame(video, video.videoWidth, video.videoHeight);
      if (fr.w !== f.w || fr.h !== f.h) return;
      const radius = t.lost ? 60 : 28;
      const score = (px: number, py: number) => {
        let m = 0;
        const vals = new Array<number>(idx.length);
        for (let k = 0; k < idx.length; k++) {
          const x = px + (idx[k] % 10000);
          const y = py + Math.floor(idx[k] / 10000);
          const v = x < 0 || y < 0 || x >= fr.w || y >= fr.h ? 128 : fr.g[y * fr.w + x];
          vals[k] = v;
          m += v;
        }
        m /= idx.length;
        let sad = 0;
        for (let k = 0; k < idx.length; k++) sad += Math.abs(vals[k] - m - tplC[k]);
        return sad / idx.length;
      };
      const bx0 = Math.round(cx - pw / 2);
      const by0 = Math.round(cy - ph / 2);
      let best = Infinity;
      let bx = bx0;
      let by = by0;
      for (let dy = -radius; dy <= radius; dy += 3) {
        for (let dx = -radius; dx <= radius; dx += 3) {
          const s = score(bx0 + dx, by0 + dy);
          if (s < best) {
            best = s;
            bx = bx0 + dx;
            by = by0 + dy;
          }
        }
      }
      // affinage au pixel près
      const cbx = bx;
      const cby = by;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const s = score(cbx + dx, cby + dy);
          if (s < best) {
            best = s;
            bx = cbx + dx;
            by = cby + dy;
          }
        }
      }
      if (best > 22) {
        if (++misses >= 3) t.lost = true;
        return;
      }
      misses = 0;
      t.lost = false;
      cx = bx + pw / 2;
      cy = by + ph / 2;
      const ncx = (cx / fr.w) * 1000;
      const ncy = (cy / fr.h) * 1000;
      t.box = [ncy - halfBoxH, ncx - halfBoxW, ncy + halfBoxH, ncx + halfBoxW];
    },
  };
  return t;
}
