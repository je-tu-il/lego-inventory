import { NextResponse } from "next/server";
import { ldrawImageUrl, lookupPartFromDumps } from "@/lib/rebrickable-dumps";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET /api/lego/parts/lookup?part=3023&color=Red → nom, couleur et image de la pièce */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const part = (searchParams.get("part") || "").trim().slice(0, 40);
  const color = (searchParams.get("color") || "").trim().slice(0, 60);

  if (!part) {
    return NextResponse.json({ error: "Référence de pièce manquante." }, { status: 400 });
  }

  try {
    const result = await lookupPartFromDumps(part, color || null);
    return NextResponse.json({ result });
  } catch (err) {
    console.error("Part lookup error:", err);
    const colorId = /^\d+$/.test(color) ? Number(color) : null;
    return NextResponse.json({
      result: {
        partNum: part,
        name: `Pièce ${part}`,
        found: false,
        color: null,
        imgUrl: colorId !== null ? ldrawImageUrl(part, colorId) : "",
        availableColors: [],
      },
    });
  }
}
