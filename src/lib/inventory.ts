import { FALLBACK_SETS } from "@/lib/fallback-catalog";
import { getSetInfoFromDumps, getSetPartsFromDumps } from "@/lib/rebrickable-dumps";
import { LegoPart, SetSearchResult } from "@/types/lego";

async function fetchFromApi(setNum: string, apiKey: string): Promise<LegoPart[]> {
  const parts: LegoPart[] = [];
  let nextUrl: string | null =
    `https://rebrickable.com/api/v3/lego/sets/${encodeURIComponent(setNum)}/parts/?page_size=1000&inc_minifig_parts=1`;
  let pageCount = 0;

  while (nextUrl && pageCount < 10) {
    const res = await fetch(nextUrl, {
      headers: { Authorization: `key ${apiKey}`, Accept: "application/json" },
      next: { revalidate: 86400 },
    });
    if (!res.ok) break;

    const data = (await res.json()) as {
      next: string | null;
      results: Array<{
        is_spare: boolean;
        quantity: number;
        element_id: string | null;
        part: { part_num: string; name: string; part_img_url: string | null };
        color: { id: number; name: string; rgb: string };
      }>;
    };

    for (const item of data.results) {
      if (item.is_spare) continue;
      const existing = parts.find(
        (p) => p.partNum === item.part.part_num && p.colorId === item.color.id
      );
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        parts.push({
          partNum: item.part.part_num,
          name: item.part.name,
          colorId: item.color.id,
          colorName: item.color.name,
          colorRgb: item.color.rgb,
          quantity: item.quantity,
          missingQty: 0,
          imgUrl: item.part.part_img_url || "",
          elementId: item.element_id || undefined,
        });
      }
    }

    nextUrl = data.next;
    pageCount++;
  }
  return parts;
}

export interface InventoryResult {
  set: SetSearchResult | null;
  parts: LegoPart[];
  mode: "rebrickable" | "dumps" | "catalog" | "none";
  message?: string;
}

/** Infos + liste complète des pièces d'un set (API Rebrickable si clé, sinon exports CSV publics) */
export async function loadSetInventory(rawSetNum: string): Promise<InventoryResult> {
  let cleanSetNum = rawSetNum.trim();

  let set: SetSearchResult | null = null;
  try {
    set = await getSetInfoFromDumps(cleanSetNum);
    if (set) cleanSetNum = set.setNum;
  } catch (err) {
    console.error("Rebrickable dumps set info error:", err);
  }

  const apiKey = process.env.REBRICKABLE_API_KEY;
  if (apiKey) {
    try {
      const parts = await fetchFromApi(cleanSetNum, apiKey);
      if (parts.length > 0) return { set, parts, mode: "rebrickable" };
    } catch (err) {
      console.error("Rebrickable parts error:", err);
    }
  }

  try {
    const parts = await getSetPartsFromDumps(cleanSetNum);
    if (parts && parts.length > 0) return { set, parts, mode: "dumps" };
  } catch (err) {
    console.error("Rebrickable dumps parts error:", err);
  }

  const fallback = FALLBACK_SETS.find(
    (s) => s.setNum.toLowerCase() === cleanSetNum.toLowerCase()
  );
  if (fallback) {
    const { parts, ...info } = fallback;
    return { set: set || info, parts: parts.map((p) => ({ ...p })), mode: "catalog" };
  }

  return {
    set,
    parts: [],
    mode: "none",
    message: set
      ? "Ce set n'a pas d'inventaire de pièces connu. Ajoutez vos pièces manuellement."
      : "Set introuvable dans le catalogue LEGO. Vérifiez le numéro (ex: 75192-1).",
  };
}
