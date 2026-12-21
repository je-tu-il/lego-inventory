import { NextResponse } from "next/server";
import { loadColors } from "@/lib/rebrickable-dumps";

export const runtime = "nodejs";

export async function GET() {
  try {
    const colors = Array.from((await loadColors()).values())
      .filter((c) => c.id >= 0)
      .sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json(
      { colors },
      { headers: { "Cache-Control": "public, max-age=86400" } }
    );
  } catch (err) {
    console.error("Colors error:", err);
    return NextResponse.json({ colors: [] });
  }
}
