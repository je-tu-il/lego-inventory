import { NextResponse } from "next/server";
import { FALLBACK_SETS } from "@/lib/fallback-catalog";
import { LegoPart } from "@/types/lego";

export async function GET(
  _request: Request,
  context: { params: Promise<{ setNum: string }> }
) {
  const { setNum } = await context.params;
  const cleanSetNum = decodeURIComponent(setNum).trim();
  const apiKey = process.env.REBRICKABLE_API_KEY;

  if (apiKey) {
    try {
      const parts: LegoPart[] = [];
      let nextUrl: string | null =
        `https://rebrickable.com/api/v3/lego/sets/${encodeURIComponent(cleanSetNum)}/parts/?page_size=500&inc_minifig_parts=1`;
      let pageCount = 0;

      while (nextUrl && pageCount < 3) {
        const res = await fetch(nextUrl, {
          headers: {
            Authorization: `key ${apiKey}`,
            Accept: "application/json",
          },
          next: { revalidate: 86400 },
        });
        if (!res.ok) break;

        const data = (await res.json()) as {
          next: string | null;
          results: Array<{
            is_spare: boolean;
            quantity: number;
            element_id: string | null;
            part: {
              part_num: string;
              name: string;
              part_img_url: string | null;
            };
            color: {
              id: number;
              name: string;
              rgb: string;
            };
          }>;
        };

        for (const item of data.results) {
          if (item.is_spare) continue;
          const existing = parts.find(
            (p) =>
              p.partNum === item.part.part_num && p.colorId === item.color.id
          );
          if (existing) {
            existing.quantity += item.quantity;
          } else {
            parts.push({
              partNum: item.part.part_num,
              name: item.part.name,
              colorId: item.color.id,
              colorName: item.color.name,
              colorRgb: item.color.rgb,
              quantity: item.quantity,
              missingQty: 0,
              imgUrl: item.part.part_img_url || "",
              elementId: item.element_id || undefined,
            });
          }
        }

        nextUrl = data.next;
        pageCount++;
      }

      if (parts.length > 0) {
        return NextResponse.json({ parts, mode: "rebrickable" });
      }
    } catch (err) {
      console.error("Rebrickable parts error:", err);
    }
  }

  const fallback = FALLBACK_SETS.find(
    (s) => s.setNum.toLowerCase() === cleanSetNum.toLowerCase()
  );
  if (fallback) {
    return NextResponse.json({ parts: fallback.parts, mode: "catalog" });
  }

  return NextResponse.json({
    parts: [],
    mode: apiKey ? "rebrickable" : "catalog",
    message:
      "Aucune liste de pièces trouvée automatiquement. Ajoutez REBRICKABLE_API_KEY dans Vercel pour charger les 20 000+ sets LEGO, ou ajoutez vos pièces manuellement.",
  });
}
