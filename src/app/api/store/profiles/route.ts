import { NextResponse } from "next/server";
import { mutate, newProfile } from "@/lib/store";

export const runtime = "nodejs";

/** POST {name} → crée un profil (membre de la famille) */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { name?: string };
  const name = (body.name || "").trim();
  if (!name) return NextResponse.json({ error: "Prénom manquant." }, { status: 400 });

  const profile = await mutate((data) => {
    const existing = data.profiles.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const p = newProfile(name, data.profiles);
    data.profiles.push(p);
    return p;
  });
  return NextResponse.json({ profile });
}
