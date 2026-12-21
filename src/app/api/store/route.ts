import { NextResponse } from "next/server";
import { readStore, summarize } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/store?rev=N → profils + sets (résumés). Renvoie {unchanged:true} si rien n'a bougé. */
export async function GET(request: Request) {
  const rev = Number(new URL(request.url).searchParams.get("rev") || 0);
  const data = await readStore();
  if (rev && rev === data.rev) {
    return NextResponse.json({ rev: data.rev, unchanged: true });
  }
  return NextResponse.json({
    rev: data.rev,
    profiles: data.profiles,
    sets: data.sets.map(summarize),
  });
}
