/**
 * Accès SANS clé API au catalogue LEGO complet, via les exports CSV publics et
 * gratuits de Rebrickable (https://rebrickable.com/downloads/).
 *
 * Les fichiers sont téléchargés une fois, mis en cache dans le dossier
 * temporaire du serveur (/tmp sur Vercel) et rafraîchis tous les 7 jours.
 */
import { createReadStream, createWriteStream, promises as fs } from "fs";
import { createGunzip } from "zlib";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import os from "os";
import path from "path";
import type { LegoPart, SetSearchResult } from "@/types/lego";
import { getLegoManualUrl } from "@/lib/fallback-catalog";

const BASE_URL = "https://cdn.rebrickable.com/media/downloads/";
const CACHE_DIR = path.join(os.tmpdir(), "brickvault-rebrickable");
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type DumpName =
  | "sets"
  | "colors"
  | "parts"
  | "elements"
  | "inventories"
  | "inventory_minifigs"
  | "inventory_parts";

export interface LegoColor {
  id: number;
  name: string;
  rgb: string;
  isTrans: boolean;
}

interface SetRow {
  setNum: string;
  name: string;
  year: number;
  numParts: number;
  imgUrl: string;
}

// ---------------------------------------------------------------------------
// Téléchargement + lecture CSV
// ---------------------------------------------------------------------------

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

function parseCsvLine(line: string): string[] {
  if (!line.includes('"')) return line.split(",");
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = false;
      } else cur += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/**
 * Parcourt un CSV ligne par ligne (en-tête ignoré). `filter` (optionnel) reçoit
 * la ligne brute et évite le découpage des lignes inutiles. Retourner `false`
 * depuis `onRow` arrête la lecture.
 */
async function eachRow(
  name: DumpName,
  onRow: (cols: string[], rawLine: string) => boolean | void,
  filter?: (rawLine: string) => boolean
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

function memo<T>(fn: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  let at = 0;
  return () => {
    if (!p || Date.now() - at > MAX_AGE_MS) {
      at = Date.now();
      p = fn().catch((err) => {
        p = null;
        throw err;
      });
    }
    return p;
  };
}

// ---------------------------------------------------------------------------
// Index en mémoire (petits fichiers)
// ---------------------------------------------------------------------------

const loadSets = memo(async () => {
  const sets: SetRow[] = [];
  const byNum = new Map<string, SetRow>();
  await eachRow("sets", (c) => {
    const row: SetRow = {
      setNum: c[0],
      name: c[1],
      year: Number(c[2]) || 0,
      numParts: Number(c[4]) || 0,
      imgUrl: c[5] || "",
    };
    sets.push(row);
    byNum.set(row.setNum.toLowerCase(), row);
  });
  return { sets, byNum };
});

export const loadColors = memo(async () => {
  const byId = new Map<number, LegoColor>();
  await eachRow("colors", (c) => {
    const id = Number(c[0]);
    byId.set(id, { id, name: c[1], rgb: c[2], isTrans: c[3] === "True" });
  });
  return byId;
});

const loadPartNames = memo(async () => {
  const names = new Map<string, string>();
  await eachRow("parts", (c) => {
    names.set(c[0], c[1]);
  });
  return names;
});

/**
 * Numéros d'élément LEGO (7 chiffres, imprimés dans les notices / magazines) :
 * un élément = une forme (part_num) dans UNE couleur. Une même forme+couleur
 * peut avoir plusieurs numéros d'élément (rééditions).
 */
const loadElements = memo(async () => {
  const byPart = new Map<string, Map<number, string[]>>();
  const byElement = new Map<string, { partNum: string; colorId: number }>();
  await eachRow("elements", (c) => {
    const part = c[1];
    const color = Number(c[2]);
    let m = byPart.get(part);
    if (!m) byPart.set(part, (m = new Map()));
    const list = m.get(color);
    if (list) list.push(c[0]);
    else m.set(color, [c[0]]);
    byElement.set(c[0], { partNum: part, colorId: color });
  });
  return { byPart, byElement };
});

export async function findElement(elementId: string) {
  const { byElement } = await loadElements();
  return byElement.get(elementId.trim()) || null;
}

/** set_num (ou fig_num) → id d'inventaire (version la plus basse) */
const loadInventories = memo(async () => {
  const best = new Map<string, { id: number; version: number }>();
  await eachRow("inventories", (c) => {
    const id = Number(c[0]);
    const version = Number(c[1]);
    const key = c[2].toLowerCase();
    const cur = best.get(key);
    if (!cur || version < cur.version) best.set(key, { id, version });
  });
  return best;
});

// ---------------------------------------------------------------------------
// API publique
// ---------------------------------------------------------------------------

function toResult(s: SetRow): SetSearchResult {
  return {
    setNum: s.setNum,
    name: s.name,
    year: s.year,
    numParts: s.numParts,
    imgUrl: s.imgUrl,
    manualUrl: getLegoManualUrl(s.setNum),
    source: "rebrickable",
  };
}

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Recherche en français : les noms du catalogue sont en anglais
const FR_SEARCH: Record<string, string[]> = {
  faucon: ["falcon"],
  millenium: ["millennium"],
  chateau: ["castle"],
  poudlard: ["hogwarts"],
  voiture: ["car"],
  camion: ["truck"],
  pompier: ["fire"],
  pompiers: ["fire"],
  maison: ["house", "home"],
  bateau: ["boat", "ship"],
  navire: ["ship"],
  avion: ["plane", "airplane", "jet"],
  fusee: ["rocket"],
  vaisseau: ["ship", "starship", "fighter"],
  etoile: ["star"],
  mort: ["death"],
  chevaliers: ["knights"],
  chevalier: ["knight"],
  lion: ["lion"],
  dragon: ["dragon"],
  ferme: ["farm"],
  hopital: ["hospital"],
  ecole: ["school"],
  gare: ["station"],
  ville: ["city", "town"],
  pirate: ["pirate"],
  pirates: ["pirates"],
  moto: ["motorcycle", "bike"],
  helicoptere: ["helicopter"],
  fleurs: ["flowers", "flower"],
  fleur: ["flower"],
  arbre: ["tree"],
  tour: ["tower"],
  pont: ["bridge"],
  dinosaure: ["dinosaur"],
  "t-rex": ["rex"],
};
const FR_STOPWORDS = new Set(["le", "la", "les", "de", "du", "des", "d", "l", "un", "une", "et"]);

export async function searchSetsFromDumps(query: string, limit = 12): Promise<SetSearchResult[]> {
  const { sets, byNum } = await loadSets();
  const q = normalize(query.trim());
  if (!q) return [];

  // Numéro exact : "75192" → "75192-1"
  const exact = byNum.get(q) || byNum.get(`${q}-1`);
  const tokens = q
    .split(/\s+/)
    .filter((t) => t && !FR_STOPWORDS.has(t))
    .map((t) => [t, ...(FR_SEARCH[t] || [])]);
  if (tokens.length === 0) return exact ? [toResult(exact)] : [];

  const scored: Array<{ s: SetRow; score: number }> = [];
  for (const s of sets) {
    if (exact && s === exact) continue;
    const num = s.setNum.toLowerCase();
    const name = normalize(s.name);
    let score = 0;
    if (num.startsWith(q)) score = 80;
    else if (tokens.every((alts) => alts.some((t) => name.includes(t) || num.includes(t)))) {
      score = name.startsWith(q) ? 60 : name.includes(q) ? 50 : 30;
    }
    if (!score) continue;
    // Les vrais sets (beaucoup de pièces, récents) passent devant
    score += Math.min(10, s.numParts / 200) + (s.year - 1950) / 20;
    scored.push({ s, score });
  }
  scored.sort((a, b) => b.score - a.score);

  const results = scored.slice(0, limit).map((x) => toResult(x.s));
  if (exact) results.unshift(toResult(exact));
  return results.slice(0, limit);
}

export async function getSetInfoFromDumps(setNum: string): Promise<SetSearchResult | null> {
  const { byNum } = await loadSets();
  const key = setNum.trim().toLowerCase();
  const s = byNum.get(key) || (!key.includes("-") ? byNum.get(`${key}-1`) : undefined);
  return s ? toResult(s) : null;
}

export function elementImageUrl(elementId: string): string {
  return `https://cdn.rebrickable.com/media/parts/elements/${elementId}.jpg`;
}

export function ldrawImageUrl(partNum: string, colorId: number): string {
  return `https://cdn.rebrickable.com/media/parts/ldraw/${colorId}/${encodeURIComponent(partNum)}.png`;
}

const inventoryCache = new Map<string, LegoPart[]>();

/** Liste complète des pièces d'un set (minifigs incluses), pièces de rechange exclues. */
export async function getSetPartsFromDumps(setNum: string): Promise<LegoPart[] | null> {
  const info = await getSetInfoFromDumps(setNum);
  if (!info) return null;
  const cached = inventoryCache.get(info.setNum);
  if (cached) return cached.map((p) => ({ ...p }));

  const [inventories, colors, names, { byPart: elements }] = await Promise.all([
    loadInventories(),
    loadColors(),
    loadPartNames(),
    loadElements(),
  ]);
  const inv = inventories.get(info.setNum.toLowerCase());
  if (!inv) return [];

  // inventaire_id → multiplicateur (1 pour le set, quantité pour chaque minifig)
  const targets = new Map<number, number>([[inv.id, 1]]);
  const figs: Array<{ fig: string; qty: number }> = [];
  const invPrefix = `${inv.id},`;
  await eachRow(
    "inventory_minifigs",
    (c) => {
      figs.push({ fig: c[1], qty: Number(c[2]) || 1 });
    },
    (raw) => raw.startsWith(invPrefix)
  );
  for (const f of figs) {
    const figInv = inventories.get(f.fig.toLowerCase());
    if (figInv) targets.set(figInv.id, (targets.get(figInv.id) || 0) + f.qty);
  }

  const parts = new Map<string, LegoPart>();
  const prefixes = Array.from(targets.keys()).map((id) => `${id},`);
  await eachRow(
    "inventory_parts",
    (c) => {
    const mult = targets.get(Number(c[0]));
    if (!mult) return;
    if (c[4] === "True") return; // pièce de rechange
    const partNum = c[1];
    const colorId = Number(c[2]);
    const qty = (Number(c[3]) || 0) * mult;
    const key = `${partNum}_${colorId}`;
    const existing = parts.get(key);
    if (existing) {
      existing.quantity += qty;
      if (!existing.imgUrl && c[5]) existing.imgUrl = c[5];
      return;
    }
    const color = colors.get(colorId);
    const elementIds = elements.get(partNum)?.get(colorId) || [];
    const fromImg = /\/elements\/(\d+)\.jpg/.exec(c[5] || "")?.[1];
    if (fromImg && !elementIds.includes(fromImg)) elementIds.unshift(fromImg);
    const elementId = fromImg || elementIds[0];
    parts.set(key, {
      partNum,
      name: names.get(partNum) || `Pièce ${partNum}`,
      colorId,
      colorName: color?.name || "Inconnue",
      colorRgb: color?.rgb || "888888",
      quantity: qty,
      missingQty: 0,
      imgUrl: c[5] || (elementId ? elementImageUrl(elementId) : ""),
      elementId,
      elementIds: elementIds.length ? elementIds : undefined,
    });
    },
    (raw) => prefixes.some((p) => raw.startsWith(p))
  );

  const list = Array.from(parts.values()).sort((a, b) => b.quantity - a.quantity);
  if (inventoryCache.size > 40) inventoryCache.delete(inventoryCache.keys().next().value!);
  inventoryCache.set(info.setNum, list);
  return list.map((p) => ({ ...p }));
}

// Noms de couleurs en français → nom Rebrickable
const FR_COLORS: Record<string, string> = {
  noir: "Black",
  blanc: "White",
  rouge: "Red",
  bleu: "Blue",
  "bleu fonce": "Dark Blue",
  "bleu clair": "Medium Azure",
  jaune: "Yellow",
  vert: "Green",
  "vert fonce": "Dark Green",
  "vert clair": "Bright Green",
  gris: "Light Bluish Gray",
  "gris clair": "Light Bluish Gray",
  "gris fonce": "Dark Bluish Gray",
  marron: "Reddish Brown",
  brun: "Reddish Brown",
  "marron fonce": "Dark Brown",
  beige: "Tan",
  "beige fonce": "Dark Tan",
  orange: "Orange",
  rose: "Bright Pink",
  violet: "Dark Purple",
  transparent: "Trans-Clear",
  "rouge transparent": "Trans-Red",
  "bleu transparent": "Trans-Dark Blue",
  dore: "Pearl Gold",
  or: "Pearl Gold",
  argent: "Flat Silver",
  "rouge fonce": "Dark Red",
  "citron vert": "Lime",
};

export async function resolveColor(query: string | number | undefined | null): Promise<LegoColor | null> {
  if (query === undefined || query === null || query === "") return null;
  const colors = await loadColors();
  if (typeof query === "number" || /^-?\d+$/.test(String(query).trim())) {
    return colors.get(Number(query)) || null;
  }
  const q = normalize(String(query).trim());
  const target = normalize(FR_COLORS[q] || q);
  const all = Array.from(colors.values());
  return (
    all.find((c) => normalize(c.name) === target) ||
    all.find((c) => normalize(c.name).startsWith(target)) ||
    all.find((c) => normalize(c.name).includes(target)) ||
    null
  );
}

export interface PartLookup {
  partNum: string;
  name: string;
  found: boolean;
  color: LegoColor | null;
  imgUrl: string;
  elementId?: string;
  elementIds?: string[];
  /** Couleurs dans lesquelles la pièce existe (d'après les éléments LEGO) */
  availableColors: LegoColor[];
}

const partImgCache = new Map<string, string>();

/** Trouve nom + image d'une pièce par sa référence (et couleur si fournie). */
export async function lookupPartFromDumps(
  partNumRaw: string,
  colorQuery?: string | number | null
): Promise<PartLookup> {
  const [names, { byPart: elements, byElement }, colors] = await Promise.all([
    loadPartNames(),
    loadElements(),
    loadColors(),
  ]);
  let partNum = partNumRaw.trim();
  if (!names.has(partNum)) {
    const lower = partNum.toLowerCase();
    for (const k of names.keys()) {
      if (k.toLowerCase() === lower) {
        partNum = k;
        break;
      }
    }
  }
  // Un numéro d'élément LEGO (ex: 4211398, imprimé sous la pièce/sur la notice) ?
  if (!names.has(partNum) && /^\d{6,8}$/.test(partNum)) {
    const el = byElement.get(partNum);
    if (el) {
      const res = await lookupPartFromDumps(el.partNum, el.colorId);
      return { ...res, elementId: partNum, imgUrl: elementImageUrl(partNum) };
    }
  }

  const found = names.has(partNum);
  const byColor = elements.get(partNum);
  const availableColors = byColor
    ? Array.from(byColor.keys())
        .map((id) => colors.get(id))
        .filter((c): c is LegoColor => !!c)
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];

  let color = await resolveColor(colorQuery);
  if (!color && availableColors.length > 0 && (colorQuery === undefined || colorQuery === null || colorQuery === "")) {
    color = availableColors[0];
  }

  let imgUrl = "";
  let elementId: string | undefined;
  let elementIds: string[] | undefined;
  if (color && byColor?.has(color.id)) {
    elementIds = byColor.get(color.id);
    elementId = elementIds![elementIds!.length - 1];
    imgUrl = elementImageUrl(elementId);
  }

  if (!imgUrl && found) {
    // Cherche une photo réelle dans les inventaires (même couleur en priorité)
    const cacheKey = `${partNum}_${color?.id ?? "any"}`;
    const hit = partImgCache.get(cacheKey);
    if (hit !== undefined) imgUrl = hit;
    else {
      let anyColorImg = "";
      const prefix = `,${partNum},`;
      await eachRow(
        "inventory_parts",
        (c) => {
        if (c[1] !== partNum || !c[5]) return;
        if (color && Number(c[2]) === color.id) {
          imgUrl = c[5];
          return false;
        }
        if (!anyColorImg) anyColorImg = c[5];
        if (!color) return false;
        },
        (raw) => raw.includes(prefix)
      );
      if (!imgUrl) imgUrl = anyColorImg;
      if (partImgCache.size > 500) partImgCache.clear();
      partImgCache.set(cacheKey, imgUrl);
    }
  }

  if (!imgUrl && color) imgUrl = ldrawImageUrl(partNum, color.id);

  return {
    partNum,
    name: names.get(partNum) || `Pièce ${partNum}`,
    found,
    color,
    imgUrl,
    elementId,
    elementIds,
    availableColors,
  };
}
