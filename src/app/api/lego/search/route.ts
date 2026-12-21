import { NextResponse } from "next/server";
import { FALLBACK_SETS, getLegoManualUrl } from "@/lib/fallback-catalog";
import { SetSearchResult } from "@/types/lego";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") || "").trim();

  if (!query || query.length < 2) {
    return NextResponse.json({
      results: FALLBACK_SETS.map(({ parts: _p, ...rest }) => rest),
      mode: process.env.REBRICKABLE_API_KEY ? "rebrickable" : "catalog",
    });
  }

  const apiKey = process.env.REBRICKABLE_API_KEY;
  if (apiKey) {
    try {
      const url = `https://rebrickable.com/api/v3/lego/sets/?search=${encodeURIComponent(query)}&page_size=12&ordering=-year`;
      const res = await fetch(url, {
        headers: {
          Authorization: `key ${apiKey}`,
          Accept: "application/json",
        },
        next: { revalidate: 3600 },
      });

      if (res.ok) {
        const data = (await res.json()) as {
          results: Array<{
            set_num: string;
            name: string;
            year: number;
            num_parts: number;
            set_img_url: string | null;
          }>;
        };

        const results: SetSearchResult[] = data.results.map((item) => ({
          setNum: item.set_num,
          name: item.name,
          year: item.year,
          numParts: item.num_parts,
          imgUrl: item.set_img_url || "",
          manualUrl: getLegoManualUrl(item.set_num),
          source: "rebrickable",
        }));

        return NextResponse.json({ results, mode: "rebrickable" });
      }
    } catch (err) {
      console.error("Rebrickable search error:", err);
    }
  }

  // Fallback sur le catalogue local intégré
  const q = query.toLowerCase();
  const filtered = FALLBACK_SETS.filter(
    (s) =>
      s.setNum.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
  ).map(({ parts: _p, ...rest }) => rest);

  return NextResponse.json({
    results: filtered,
    mode: "catalog",
  });
}
