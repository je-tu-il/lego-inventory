import { NextResponse } from "next/server";
import { mutate, readStore } from "@/lib/store";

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

/** DELETE → supprime le set */
export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const ok = await mutate((d) => {
    const before = d.sets.length;
    d.sets = d.sets.filter((s) => s.id !== id);
    return d.sets.length !== before;
  });
  return NextResponse.json({ ok });
}
