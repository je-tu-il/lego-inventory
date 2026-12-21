import { NextResponse } from "next/server";
import { Type } from "@google/genai";
import { aiErrorResponse, geminiJson, inlineImage } from "@/lib/gemini";
import { lookupPartFromDumps } from "@/lib/rebrickable-dumps";
import { readStore } from "@/lib/store";
import type { LegoPart } from "@/types/lego";

export const runtime = "nodejs";
export const maxDuration = 60;

interface AiAnswer {
  candidates?: Array<{ index: number; confidence: number }>;
  guess?: { partNum: string; name: string; colorName: string; confidence: number };
}

/**
 * POST {imageBase64, setId?}
 * Avec un set : l'IA choisit parmi les pièces du set (très fiable, réponse = index).
 * Sans set   : l'IA devine la référence, puis on retrouve l'image dans le catalogue.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    imageBase64?: string;
    setId?: string;
  };
  if (!body.imageBase64) {
    return NextResponse.json({ error: "Image manquante." }, { status: 400 });
  }

  let setParts: LegoPart[] = [];
  if (body.setId) {
    const data = await readStore();
    setParts = data.sets.find((s) => s.id === body.setId)?.parts || [];
  }

  try {
    const list = setParts
      .slice(0, 1200)
      .map((p, i) => `${i}|${p.partNum}|${p.name}|${p.colorName}`)
      .join("\n");

    const prompt = setParts.length
      ? `Photo d'UNE pièce LEGO. Voici l'inventaire du set (index|ref|nom|couleur) :
${list}

Donne les 3 index les plus probables (forme ET couleur), du plus probable au moins probable, avec une confiance 0-1.
Remplis aussi "guess" avec ta propre identification (ref Rebrickable/BrickLink, nom anglais, couleur LEGO) au cas où la pièce ne serait pas dans la liste.`
      : `Photo d'UNE pièce LEGO. Identifie-la : référence Rebrickable/BrickLink (ex: 3023, 28910), nom anglais, couleur LEGO officielle (ex: Light Bluish Gray), confiance 0-1. Mets candidates à [].`;

    const { data, usage } = await geminiJson<AiAnswer>(
      [inlineImage(body.imageBase64), { text: prompt }],
      {
        type: Type.OBJECT,
        properties: {
          candidates: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                index: { type: Type.INTEGER },
                confidence: { type: Type.NUMBER },
              },
              required: ["index", "confidence"],
            },
          },
          guess: {
            type: Type.OBJECT,
            properties: {
              partNum: { type: Type.STRING },
              name: { type: Type.STRING },
              colorName: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
            },
            required: ["partNum", "name", "colorName", "confidence"],
          },
        },
        required: ["candidates", "guess"],
      },
      300
    );

    const seen = new Set<string>();
    const candidates: Array<LegoPart & { confidence: number; inSet: boolean }> = [];
    for (const c of data.candidates || []) {
      const p = setParts[c.index];
      if (!p) continue;
      const key = `${p.partNum}_${p.colorId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ ...p, confidence: c.confidence, inSet: true });
    }

    // Identification libre (hors set ou en complément)
    if (data.guess?.partNum && (candidates.length === 0 || (candidates[0]?.confidence ?? 0) < 0.5)) {
      try {
        const info = await lookupPartFromDumps(data.guess.partNum, data.guess.colorName);
        const key = `${info.partNum}_${info.color?.id}`;
        if (!seen.has(key)) {
          candidates.push({
            partNum: info.partNum,
            name: info.found ? info.name : data.guess.name,
            colorId: info.color?.id ?? -1,
            colorName: info.color?.name || data.guess.colorName,
            colorRgb: info.color?.rgb || "888888",
            quantity: 1,
            missingQty: 0,
            imgUrl: info.imgUrl,
            elementId: info.elementId,
            confidence: data.guess.confidence || 0.3,
            inSet: false,
          });
        }
      } catch {
        // catalogue indisponible : on ignore
      }
    }

    return NextResponse.json({ candidates: candidates.slice(0, 4), usage });
  } catch (err) {
    const e = aiErrorResponse(err);
    return NextResponse.json(e.body, { status: e.status });
  }
}
