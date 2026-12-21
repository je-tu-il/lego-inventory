import { NextResponse } from "next/server";
import { loadSetInventory } from "@/lib/inventory";
import { getLegoManualUrl } from "@/lib/fallback-catalog";
import { mutate, newStoredSet, readStore, summarize } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST {ownerId, setNum} → ajoute un set LEGO (pièces chargées côté serveur). {ownerId, name} → set libre. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    ownerId?: string;
    setNum?: string;
    name?: string;
  };
  const data = await readStore();
  if (!body.ownerId || !data.profiles.some((p) => p.id === body.ownerId)) {
    return NextResponse.json({ error: "Profil inconnu." }, { status: 400 });
  }

  const ownerId = body.ownerId;

  if (body.setNum) {
    const inv = await loadSetInventory(body.setNum);
    if (!inv.set && inv.parts.length === 0) {
      return NextResponse.json({ error: inv.message || "Set introuvable." }, { status: 404 });
    }
    const info = inv.set!;
    const already = data.sets.find((s) => s.ownerId === ownerId && s.setNum === info.setNum);
    if (already) return NextResponse.json({ set: summarize(already), existed: true });

    const stored = await mutate((d) => {
      const s = newStoredSet(
        {
          setNum: info.setNum,
          name: info.name,
          year: info.year,
          numParts: info.numParts,
          imgUrl: info.imgUrl,
          manualUrl: info.manualUrl || getLegoManualUrl(info.setNum),
          parts: inv.parts,
          addedAt: new Date().toISOString(),
          source: inv.mode === "rebrickable" ? "rebrickable" : "catalog",
        },
        ownerId
      );
      d.sets.unshift(s);
      return s;
    });
    return NextResponse.json({ set: summarize(stored), message: inv.message });
  }

  const name = (body.name || "").trim().slice(0, 80);
  if (!name) return NextResponse.json({ error: "Nom ou numéro manquant." }, { status: 400 });
  const stored = await mutate((d) => {
    const s = newStoredSet(
      {
        setNum: `PERSO-${Date.now().toString().slice(-5)}`,
        name,
        year: new Date().getFullYear(),
        numParts: 0,
        imgUrl: "",
        manualUrl: "",
        parts: [],
        addedAt: new Date().toISOString(),
        source: "custom",
      },
      ownerId
    );
    d.sets.unshift(s);
    return s;
  });
  return NextResponse.json({ set: summarize(stored) });
}
