import { NextResponse } from "next/server";
import { lookupPartFromDumps } from "@/lib/rebrickable-dumps";
import { countMissing, mutate, readStore, syncCheck } from "@/lib/store";
import type { LegoPart } from "@/types/lego";

export const runtime = "nodejs";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST
 *  {partNum, colorId, delta}       → ajuste le nombre de pièces manquantes (+1 / -1)
 *  {partNum, colorId, missingQty}  → fixe le nombre
 *  {add: "6170278", color?, qty?}  → ajoute une pièce (référence ou n° d'élément LEGO) comme manquante
 */
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as {
    partNum?: string;
    colorId?: number;
    delta?: number;
    missingQty?: number;
    add?: string;
    color?: string;
    qty?: number;
  };

  const data = await readStore();
  if (!data.sets.some((s) => s.id === id)) {
    return NextResponse.json({ error: "Set introuvable." }, { status: 404 });
  }

  if (body.add) {
    const info = await lookupPartFromDumps(String(body.add).slice(0, 40), body.color || null);
    const qty = Math.max(1, Math.min(99, Number(body.qty) || 1));
    const part = await mutate((d) => {
      const set = d.sets.find((s) => s.id === id);
      if (!set) return null;
      const before = countMissing(set);
      const colorId = info.color?.id ?? -1;
      const existing = set.parts.find((p) => p.partNum === info.partNum && p.colorId === colorId);
      if (existing) {
        existing.missingQty = Math.min(existing.quantity, existing.missingQty + qty);
        set.updatedAt = new Date().toISOString();
        syncCheck(set, before);
        return existing;
      }
      const p: LegoPart = {
        partNum: info.partNum,
        name: info.name,
        colorId,
        colorName: info.color?.name || "Inconnue",
        colorRgb: info.color?.rgb || "888888",
        quantity: qty,
        missingQty: qty,
        imgUrl: info.imgUrl,
        elementId: info.elementId,
        elementIds: info.elementIds,
      };
      set.parts.unshift(p);
      set.updatedAt = new Date().toISOString();
      syncCheck(set, before);
      return p;
    });
    return NextResponse.json({ part, found: info.found });
  }

  if (!body.partNum || typeof body.colorId !== "number") {
    return NextResponse.json({ error: "Pièce manquante." }, { status: 400 });
  }

  const part = await mutate((d) => {
    const set = d.sets.find((s) => s.id === id);
    const p = set?.parts.find((x) => x.partNum === body.partNum && x.colorId === body.colorId);
    if (!set || !p) return null;
    const before = countMissing(set);
    const target =
      typeof body.missingQty === "number" ? body.missingQty : p.missingQty + (Number(body.delta) || 0);
    p.missingQty = Math.max(0, Math.min(p.quantity, Math.round(target)));
    set.updatedAt = new Date().toISOString();
    syncCheck(set, before);
    return p;
  });
  if (!part) return NextResponse.json({ error: "Pièce introuvable." }, { status: 404 });
  return NextResponse.json({ part });
}
