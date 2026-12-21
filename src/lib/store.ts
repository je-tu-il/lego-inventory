/**
 * Stockage partagé (synchronisé entre tous les appareils de la maison).
 * Un simple fichier JSON sur le PC qui fait tourner le serveur : data/brickvault.json
 */
import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { LegoPart, LegoSet } from "@/types/lego";

export interface Profile {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

/** Vérification à la main : « tout est là » ou « il manque des pièces » */
export interface SetCheck {
  status: "complete" | "incomplete";
  at: string;
  by: string;
}

export interface StoredSet extends LegoSet {
  id: string;
  ownerId: string;
  updatedAt: string;
  check?: SetCheck;
}

/** Version allégée envoyée aux téléphones pour la liste (sans toutes les pièces) */
export interface SetSummary extends Omit<StoredSet, "parts"> {
  partsCount: number;
  missing: LegoPart[];
}

interface StoreData {
  version: 1;
  rev: number;
  profiles: Profile[];
  sets: StoredSet[];
}

const DATA_DIR = process.env.BRICKVAULT_DATA_DIR || path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "brickvault.json");

const PROFILE_COLORS = ["#f59e0b", "#ef4444", "#10b981", "#3b82f6", "#a855f7", "#ec4899", "#14b8a6", "#f97316"];

// Partagé entre les modules (Next peut charger plusieurs copies d'un module)
const g = globalThis as unknown as {
  __bvStore?: Promise<StoreData>;
  __bvQueue?: Promise<unknown>;
  __bvSaveTimer?: ReturnType<typeof setTimeout> | null;
};

async function load(): Promise<StoreData> {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as StoreData;
    return { version: 1, rev: parsed.rev || 1, profiles: parsed.profiles || [], sets: parsed.sets || [] };
  } catch {
    return { version: 1, rev: 1, profiles: [], sets: [] };
  }
}

function getStore(): Promise<StoreData> {
  if (!g.__bvStore) g.__bvStore = load();
  return g.__bvStore;
}

async function writeNow() {
  const data = await getStore();
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data), "utf8");
  await fs.rename(tmp, DATA_FILE);
}

function scheduleSave() {
  if (g.__bvSaveTimer) clearTimeout(g.__bvSaveTimer);
  g.__bvSaveTimer = setTimeout(() => {
    g.__bvSaveTimer = null;
    writeNow().catch((err) => console.error("BrickVault save error:", err));
  }, 250);
}

/** Exécute les modifications une par une (pas de conflit entre téléphones) */
export async function mutate<T>(fn: (data: StoreData) => T | Promise<T>): Promise<T> {
  const run = async () => {
    const data = await getStore();
    const result = await fn(data);
    data.rev++;
    scheduleSave();
    return result;
  };
  const next = (g.__bvQueue || Promise.resolve()).then(run, run);
  g.__bvQueue = next.catch(() => undefined);
  return next;
}

export async function readStore(): Promise<StoreData> {
  return getStore();
}

export function summarize(s: StoredSet): SetSummary {
  const { parts, ...rest } = s;
  return { ...rest, partsCount: parts.length, missing: parts.filter((p) => p.missingQty > 0) };
}

export function newProfile(name: string, existing: Profile[]): Profile {
  return {
    id: randomUUID(),
    name: name.trim().slice(0, 30),
    color: PROFILE_COLORS[existing.length % PROFILE_COLORS.length],
    createdAt: new Date().toISOString(),
  };
}

export function newStoredSet(base: LegoSet, ownerId: string): StoredSet {
  return { ...base, id: randomUUID(), ownerId, updatedAt: new Date().toISOString() };
}

/**
 * Garde la vérification cohérente quand on marque / retrouve des pièces :
 *  - un set « complet » où l'on marque une manquante devient « incomplet »
 *  - un set « incomplet » dont on retrouve la dernière pièce devient « complet »
 */
export function syncCheck(set: StoredSet, missingBefore: number) {
  if (!set.check) return;
  const now = set.parts.reduce((a, p) => a + p.missingQty, 0);
  if (now > 0 && set.check.status === "complete") set.check = { ...set.check, status: "incomplete" };
  else if (now === 0 && missingBefore > 0 && set.check.status === "incomplete")
    set.check = { ...set.check, status: "complete" };
}

export function countMissing(set: StoredSet) {
  return set.parts.reduce((a, p) => a + p.missingQty, 0);
}

export function partKey(p: { partNum: string; colorId: number }) {
  return `${p.partNum}_${p.colorId}`;
}
