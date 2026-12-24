import { NextResponse } from "next/server";
import { elementResolver } from "@/lib/manual-elements";
import { getManualIndex, getManualState, getPartialManual, manualNumber, startManual } from "@/lib/manual";
import { readStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function respond(id: string, start: boolean) {
  const set = (await readStore()).sets.find((s) => s.id === id);
  if (!set) return NextResponse.json({ error: "Set introuvable." }, { status: 404 });
  const num = manualNumber(set.setNum);
  if (!num) return NextResponse.json({ status: "unavailable", error: "Pas de notice officielle pour un set perso." });
  const state = start ? await startManual(num) : await getManualState(num);
  const idx = state.status === "ready" ? await getManualIndex(num) : await getPartialManual(num);
  if (!idx) return NextResponse.json(state);

  const resolve = await elementResolver(
    set.parts,
    idx.pages.flatMap((p) => p.items).filter((i) => i.inv && i.el).map((i) => ({ el: i.el!, q: i.q }))
  );
  const pages = [];
  for (const p of idx.pages) {
    const items = [];
    for (const it of p.items) {
      const keys = await Promise.all((it.el ? [it.el] : (it.alt ?? [])).map(resolve));
      items.push({
        key: it.el && keys[0].length === 1 ? keys[0][0] : null,
        el: it.el,
        // hésitation : on propose les plus plausibles, la personne touche la bonne
        alt: it.el && keys[0].length <= 1 ? undefined : [...new Set(keys.flat())].slice(0, 8),
        q: it.q,
        box: it.box,
        inv: it.inv,
      });
    }
    pages.push({ b: p.b, n: p.n, r: p.r, items, wait: p.wait });
  }
  return NextResponse.json({ status: "ready", num, booklets: idx.booklets.length, progress: idx.progress, pages });
}

/** GET → état de la notice, et son contenu quand elle est prête */
export async function GET(_req: Request, ctx: Ctx) {
  return respond((await ctx.params).id, false);
}

/** POST → la prépare si besoin (téléchargement depuis lego.com + analyse locale) */
export async function POST(_req: Request, ctx: Ctx) {
  return respond((await ctx.params).id, true);
}
