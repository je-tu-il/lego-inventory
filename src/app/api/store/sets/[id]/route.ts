import { NextResponse } from "next/server";
import { mutate, readStore, setMissing } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET → set complet avec toutes ses pièces */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const data = await readStore();
  const set = data.sets.find((s) => s.id === id);
  if (!set) return NextResponse.json({ error: "Set introuvable." }, { status: 404 });
  return NextResponse.json({ set, rev: data.rev });
}

/**
 * PATCH {check: "complete" | "incomplete" | null, by, clearMissing?}
 * → marque le set comme vérifié (complet / il manque des pièces) ou annule la vérification.
 */
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as {
    check?: "complete" | "incomplete" | null;
    by?: string;
    clearMissing?: boolean;
  };
  const result = await mutate((d) => {
    const set = d.sets.find((s) => s.id === id);
    if (!set) return null;
    if (body.check === "complete" || body.check === "incomplete") {
      if (body.check === "complete" && body.clearMissing) set.parts.forEach((p) => p.missingQty && setMissing(p, 0));
      set.check = { status: body.check, at: new Date().toISOString(), by: String(body.by || set.ownerId) };
    } else {
      delete set.check;
    }
    set.checkAt = set.updatedAt = new Date().toISOString();
    return { check: set.check ?? null };
  });
  if (!result) return NextResponse.json({ error: "Set introuvable." }, { status: 404 });
  return NextResponse.json(result);
}

/** DELETE → supprime le set */
export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const ok = await mutate((d) => {
    const before = d.sets.length;
    d.sets = d.sets.filter((s) => s.id !== id);
    if (d.sets.length !== before) d.deleted[id] = new Date().toISOString();
    return d.sets.length !== before;
  });
  return NextResponse.json({ ok });
}
