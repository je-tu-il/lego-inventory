import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import { aiErrorResponse, geminiJson, inlineImage, withResolution } from "@/lib/gemini";
import { aiKey } from "@/lib/ai-key";
import { contactSheet } from "@/lib/part-images";
import { palette, shortlist } from "@/lib/part-shortlist";
import { lookupPartFromDumps } from "@/lib/rebrickable-dumps";
import { readStore } from "@/lib/store";
import type { LegoPart } from "@/types/lego";

export const runtime = "nodejs";
export const maxDuration = 60;

interface AiAnswer {
  candidates?: Array<{ index: number; confidence: number }>;
  guess?: { partNum: string; name: string; colorName: string; confidence: number };
}

const CANDIDATES: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: { index: { type: Type.INTEGER }, confidence: { type: Type.NUMBER } },
    required: ["index", "confidence"],
  },
};

const COLS = 8;
const MAX = 48;

/**
 * POST {imageBase64, setId?}
 * Avec un set : tri local d'abord. La couleur de la pièce élimine la plupart des pièces du set (gratuit),
 *   puis l'IA compare la photo à UNE planche d'images des pièces restantes et répond par des numéros.
 * Sans set (ou set sans pièces) : l'IA devine la référence, puis on la retrouve dans le catalogue.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { imageBase64?: string; setId?: string };
  if (!body.imageBase64) {
    return NextResponse.json({ error: "Image manquante." }, { status: 400 });
  }
  const photo = Buffer.from(body.imageBase64.replace(/^data:[^,]+,/, ""), "base64");

  try {
    let setParts: LegoPart[] = [];
    if (body.setId) {
      const all = (await readStore()).sets.find((s) => s.id === body.setId)?.parts || [];
      setParts = await shortlist(all, await palette(photo), MAX);
    }
    // Sans clé d'IA : les pièces du set dont la couleur colle le mieux, à choisir à l'œil
    if (setParts.length && !aiKey())
      return NextResponse.json({ candidates: setParts.slice(0, 18).map((p) => ({ ...p, confidence: 0, inSet: true })) });
    const image = withResolution(inlineImage(body.imageBase64), "MEDIUM");

    const { data, usage } = setParts.length
      ? await geminiJson<AiAnswer>(
          [
            image,
            withResolution(
              inlineImage(await contactSheet(setParts, COLS, 128)),
              "HIGH"
            ),
            {
              text: `Image 1 : une pièce LEGO. Image 2 : planche de pièces numérotées de 0 à ${setParts.length - 1}. Quels numéros sont la même pièce (même forme, même nombre de tenons, même couleur ; l'angle peut différer) ? Les 3 plus probables, le meilleur d'abord, confiance 0-1.`,
            },
          ],
          { type: Type.OBJECT, properties: { candidates: CANDIDATES }, required: ["candidates"] },
          120
        )
      : await geminiJson<AiAnswer>(
          [
            image,
            {
              text: "Photo d'UNE pièce LEGO. Identifie-la : référence Rebrickable/BrickLink (ex: 3023), nom anglais, couleur LEGO officielle (ex: Light Bluish Gray), confiance 0-1.",
            },
          ],
          {
            type: Type.OBJECT,
            properties: {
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
            required: ["guess"],
          },
          120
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

    // Identification libre (hors set)
    if (data.guess?.partNum) {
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
