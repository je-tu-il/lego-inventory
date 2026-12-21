import { NextResponse } from "next/server";
import { mutate, newStoredSet, readStore } from "@/lib/store";
import type { LegoSet } from "@/types/lego";

export const runtime = "nodejs";

/** POST {ownerId, sets} → importe les sets enregistrés sur un appareil (ancienne version / sauvegarde JSON) */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { ownerId?: string; sets?: LegoSet[] };
  const data = await readStore();
  if (!body.ownerId || !data.profiles.some((p) => p.id === body.ownerId)) {
    return NextResponse.json({ error: "Profil inconnu." }, { status: 400 });
  }
  const incoming = Array.isArray(body.sets) ? body.sets.slice(0, 500) : [];
  const ownerId = body.ownerId;

  const imported = await mutate((d) => {
    let count = 0;
    for (const s of incoming) {
      if (!s || typeof s.setNum !== "string" || !Array.isArray(s.parts)) continue;
      const existing = d.sets.find((x) => x.ownerId === ownerId && x.setNum === s.setNum);
      if (existing) {
        // fusion des pièces manquantes
        for (const p of s.parts) {
          if (!p.missingQty) continue;
          const t = existing.parts.find((x) => x.partNum === p.partNum && x.colorId === p.colorId);
          if (t) t.missingQty = Math.max(t.missingQty, Math.min(t.quantity, p.missingQty));
          else existing.parts.unshift(p);
        }
      } else {
        d.sets.push(newStoredSet({ ...s, addedAt: s.addedAt || new Date().toISOString() }, ownerId));
      }
      count++;
    }
    return count;
  });
  return NextResponse.json({ imported });
}
