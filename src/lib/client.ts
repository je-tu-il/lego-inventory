"use client";

import type { LegoPart, LegoSet } from "@/types/lego";

export interface Profile {
  id: string;
  name: string;
  color: string;
}

export interface SetSummary extends Omit<LegoSet, "parts"> {
  id: string;
  ownerId: string;
  updatedAt: string;
  partsCount: number;
  missing: LegoPart[];
}

export interface FullSet extends LegoSet {
  id: string;
  ownerId: string;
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
