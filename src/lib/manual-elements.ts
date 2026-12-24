import { findElement } from "@/lib/rebrickable-dumps";
import type { LegoPart } from "@/types/lego";

/** Référence de moule sans variante ni décor : « 3069bpr0174 » → « 3069 » */
const baseRef = (p: string) => /^\d+/.exec(p)?.[0] ?? p;

/**
 * n° d'élément imprimé dans la notice → pièce(s) du set (clé « ref_couleur »).
 * Une seule clé = sûr ; plusieurs = à choisir ; aucune = pièce hors inventaire.
 */
export async function elementResolver(parts: LegoPart[], inventory: Array<{ el: string; q: number }>) {
  const key = (p: LegoPart) => `${p.partNum}_${p.colorId}`;
  const known = new Map<string, string[]>();
  const unknown: Array<{ el: string; q: number }> = [];
  for (const { el, q } of inventory) {
    if (known.has(el)) continue;
    const info = await findElement(el).catch(() => null);
    let hit = parts.find(
      (p) =>
        p.elementId === el ||
        p.elementIds?.includes(el) ||
        p.imgUrl.endsWith(`/${el}.jpg`) ||
        (info && p.partNum === info.partNum && p.colorId === info.colorId)
    );
    if (!hit && info) {
      // même pièce, autre variante de moule : acceptée seulement s'il n'y a pas d'ambiguïté
      const near = parts.filter((p) => p.colorId === info.colorId && baseRef(p.partNum) === baseRef(info.partNum));
      if (near.length === 1) hit = near[0];
    }
    if (hit) known.set(el, [key(hit)]);
    else unknown.push({ el, q });
  }
  // Numéros absents du catalogue : par élimination parmi les pièces du set que rien ne réclame,
  // en se servant de la quantité imprimée.
  const used = new Set([...known.values()].flat());
  const free = parts.filter((p) => !used.has(key(p)) && !/sticker/i.test(p.name));
  for (const u of unknown) {
    const same = free.filter((p) => p.quantity === u.q);
    const alone = same.length === 1 && unknown.filter((x) => x.q === u.q).length === 1;
    known.set(u.el, alone ? [key(same[0])] : (same.length ? same : free).slice(0, 8).map(key));
  }
  return async (el: string): Promise<string[]> => known.get(el) ?? [];
}
