import { NextResponse } from "next/server";
import { getManualIndex, locatePage, manualNumber } from "@/lib/manual";
import { readStore } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST {imageBase64} : photo du livret papier → page de la notice. Aucun appel à l'IA. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { imageBase64 } = (await req.json().catch(() => ({}))) as { imageBase64?: string };
  if (!imageBase64) return NextResponse.json({ error: "Image manquante." }, { status: 400 });
  const set = (await readStore()).sets.find((s) => s.id === id);
  const num = set && manualNumber(set.setNum);
  const idx = num ? await getManualIndex(num) : null;
  if (!idx) return NextResponse.json({ error: "Notice pas encore prête." }, { status: 409 });

  const t0 = Date.now();
  try {
    const hits = await locatePage(num!, idx, Buffer.from(imageBase64.replace(/^data:[^,]+,/, ""), "base64"));
    const [a] = hits;
    // Double page : les deux pages voisines sont sur la photo, elles ne se font pas concurrence.
    const rival = hits.find((h) => h !== a && !(h.b === a.b && Math.abs(h.n - a.n) === 1));
    const sure = !!a && a.sim >= 0.45 && a.cover >= 0.25 && (!rival || a.sim - rival.sim >= 0.05);
    const beside = sure
      ? hits.find((h) => h.b === a.b && (a.n % 2 ? h.n === a.n - 1 : h.n === a.n + 1) && h.sim >= 0.45 && a.sim - h.sim < 0.2)
      : undefined;
    return NextResponse.json({
      found: sure ? a : null,
      beside: beside ?? null,
      guesses: hits.filter((h) => h.sim > 0.15).slice(0, 4),
      ms: Date.now() - t0,
    });
  } catch (err) {
    console.error("Lecture de page:", err);
    return NextResponse.json({ error: "Lecture de la photo impossible." }, { status: 500 });
  }
}
