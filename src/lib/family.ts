/**
 * Réunir les données de deux téléphones, sans serveur central.
 *
 * Chacun envoie tout ce qu'il sait, en version courte : la liste des pièces d'un set officiel n'est
 * pas envoyée (chaque téléphone a le catalogue), seulement ce qu'on y a changé. Le plus récent
 * gagne, pièce par pièce : deux personnes peuvent trier le même set en même temps.
 */
import { countMissing, type Profile, type StoreData, type StoredSet, syncCheck, UNCHANGED } from "@/lib/store";
import type { LegoPart } from "@/types/lego";

export interface FamilyPack {
  v: 1;
  profiles: Profile[];
  deleted: Record<string, string>;
  /** full = toutes les pièces y sont (set perso ou venu d'un ordinateur) */
  sets: Array<StoredSet & { full?: boolean }>;
}

const official = (s: StoredSet) => s.source !== "custom";
const key = (p: LegoPart) => `${p.partNum}_${p.colorId}`;

export function pack(data: StoreData): FamilyPack {
  return {
    v: 1,
    profiles: data.profiles,
    deleted: data.deleted,
    sets: data.sets.map((s) =>
      official(s) ? { ...s, parts: s.parts.filter((p) => p.at || p.missingQty) } : { ...s, full: true }
    ),
  };
}

export function isPack(x: unknown): x is FamilyPack {
  const p = x as FamilyPack;
  return !!p && p.v === 1 && Array.isArray(p.profiles) && Array.isArray(p.sets) && typeof p.deleted === "object" && !!p.deleted;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const count = (v: unknown) => Math.max(0, Math.min(99999, Math.round(Number(v) || 0)));
/** Une adresse d'image ne peut venir que d'un site, jamais d'autre chose */
const link = (v: unknown) => (/^https:\/\//.test(text(v, 400)) ? text(v, 400) : "");
/** Une date dans le futur gagnerait toujours : elle est ramenée à maintenant */
const date = (v: unknown) => {
  const t = Date.parse(text(v, 40));
  return Number.isNaN(t) ? undefined : new Date(Math.min(t, Date.now())).toISOString();
};

function cleanPart(p: LegoPart): LegoPart {
  const quantity = count(p.quantity);
  return {
    partNum: text(p.partNum, 40),
    name: text(p.name, 200),
    colorId: Number.isInteger(p.colorId) ? p.colorId : -1,
    colorName: text(p.colorName, 60),
    colorRgb: /^[0-9a-f]{6}$/i.test(p.colorRgb) ? p.colorRgb : "888888",
    quantity,
    missingQty: Math.min(quantity, count(p.missingQty)),
    at: date(p.at),
    imgUrl: link(p.imgUrl),
    elementId: p.elementId ? text(p.elementId, 12) : undefined,
    elementIds: Array.isArray(p.elementIds) ? p.elementIds.slice(0, 30).map((e) => text(e, 12)) : undefined,
  };
}

const newer = (a?: string, b?: string) => (a || "") > (b || "");

/**
 * Ajoute à `data` ce que l'autre téléphone sait de plus récent. À appeler dans `mutate`.
 * Rend UNCHANGED si on savait déjà tout : les téléphones s'arrêtent alors de se répondre.
 */
export async function merge(
  data: StoreData,
  from: FamilyPack,
  catalogue: (setNum: string) => Promise<LegoPart[]>
): Promise<{ sets: number } | typeof UNCHANGED> {
  let changed = false;
  let sets = 0;

  for (const [id, at] of Object.entries(from.deleted)) {
    if (data.deleted[id]) continue;
    data.deleted[id] = date(at) ?? new Date().toISOString();
    data.sets = data.sets.filter((s) => s.id !== id);
    changed = true;
  }
  for (const p of from.profiles.slice(0, 50)) {
    if (!text(p.id, 60) || !text(p.name, 30) || data.profiles.some((x) => x.id === p.id)) continue;
    data.profiles.push({
      id: text(p.id, 60),
      name: text(p.name, 30),
      color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : "#f59e0b",
      createdAt: date(p.createdAt) ?? new Date().toISOString(),
    });
    changed = true;
  }

  for (const s of from.sets.slice(0, 2000)) {
    if (!text(s.id, 60) || !text(s.setNum, 40) || !Array.isArray(s.parts) || data.deleted[s.id]) continue;
    let touched = false;
    let mine = data.sets.find((x) => x.id === s.id);
    if (!mine) {
      const known = s.full ? null : await catalogue(s.setNum);
      // Set absent du catalogue de ce téléphone : il arrivera quand le catalogue sera à jour
      if (known && !known.length && s.numParts > 0) continue;
      mine = {
        id: text(s.id, 60),
        ownerId: text(s.ownerId, 60),
        setNum: text(s.setNum, 40),
        name: text(s.name, 200),
        year: count(s.year),
        numParts: count(s.numParts),
        imgUrl: link(s.imgUrl),
        manualUrl: link(s.manualUrl),
        parts: known ?? [],
        addedAt: date(s.addedAt) ?? new Date().toISOString(),
        updatedAt: date(s.updatedAt) ?? new Date().toISOString(),
        source: s.source === "custom" ? "custom" : s.source === "rebrickable" ? "rebrickable" : "catalog",
      };
      data.sets.push(mine);
      touched = true;
      sets++;
    }
    const before = countMissing(mine);
    const byKey = new Map(mine.parts.map((p) => [key(p), p]));
    for (const raw of s.parts.slice(0, 20000)) {
      const p = cleanPart(raw);
      if (!p.partNum) continue;
      const have = byKey.get(key(p));
      if (!have) {
        mine.parts.unshift(p);
        byKey.set(key(p), p);
        touched = true;
      } else if (newer(p.at, have.at) || (!p.at && !have.at && p.missingQty > have.missingQty)) {
        have.missingQty = Math.min(have.quantity, p.missingQty);
        have.at = p.at;
        touched = true;
      }
    }
    const checkAt = date(s.checkAt) ?? date(s.check?.at);
    if (newer(checkAt, mine.checkAt ?? mine.check?.at)) {
      mine.checkAt = checkAt;
      if (s.check?.status === "complete" || s.check?.status === "incomplete")
        mine.check = { status: s.check.status, at: date(s.check.at) ?? checkAt!, by: text(s.check.by, 60) };
      else delete mine.check;
      touched = true;
    }
    if (touched) {
      if (newer(date(s.updatedAt), mine.updatedAt)) mine.updatedAt = date(s.updatedAt)!;
      syncCheck(mine, before);
      changed = true;
    }
  }
  return changed ? { sets } : UNCHANGED;
}
