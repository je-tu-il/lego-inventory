import { NextResponse } from "next/server";
import { Type, type Part } from "@google/genai";
import { aiErrorResponse, fetchImagePart, geminiJson, inlineImage } from "@/lib/gemini";

export const runtime = "nodejs";
export const maxDuration = 60;

interface Target {
  partNum: string;
  colorId: number;
  name: string;
  colorName: string;
  imgUrl?: string;
}

/**
 * POST {imageBase64, targets: [...]} → retrouve les pièces cherchées dans une photo de vrac.
 * On envoie à l'IA l'image de référence de chaque pièce cherchée (bien plus fiable qu'un nom).
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    imageBase64?: string;
    targets?: Target[];
  };
  if (!body.imageBase64) {
    return NextResponse.json({ error: "Image manquante." }, { status: 400 });
  }
  const targets = (body.targets || []).slice(0, 8);
  if (targets.length === 0) {
    return NextResponse.json({ matches: [], error: "Choisissez au moins une pièce à chercher." });
  }

  try {
    const refs = await Promise.all(targets.map((t) => (t.imgUrl ? fetchImagePart(t.imgUrl) : null)));
    const parts: Part[] = [];
    targets.forEach((t, i) => {
      parts.push({ text: `Pièce cherchée n°${i} : ${t.name} — couleur ${t.colorName} (ref ${t.partNum})` });
      if (refs[i]) parts.push(refs[i]!);
    });
    parts.push({ text: "Photo du tas de pièces LEGO :" });
    parts.push(inlineImage(body.imageBase64));
    parts.push({
      text: `Trouve dans la photo du tas les pièces cherchées (même forme ET même couleur que les images de référence).
Pour chaque pièce trouvée, renvoie son numéro, une confiance 0-1, une indication de position en français (courte) et une boîte [ymin, xmin, ymax, xmax] normalisée 0-1000.
Ne renvoie que les correspondances avec confiance >= 0.5. Si rien n'est visible, matches = [].`,
    });

    const { data, usage } = await geminiJson<{
      matches?: Array<{ target: number; confidence: number; locationHint: string; box: number[] }>;
    }>(
      parts,
      {
        type: Type.OBJECT,
        properties: {
          matches: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                target: { type: Type.INTEGER },
                confidence: { type: Type.NUMBER },
                locationHint: { type: Type.STRING },
                box: { type: Type.ARRAY, items: { type: Type.INTEGER } },
              },
              required: ["target", "confidence", "locationHint", "box"],
            },
          },
        },
        required: ["matches"],
      },
      600
    );

    const matches = (data.matches || [])
      .filter((m) => targets[m.target] && m.confidence >= 0.5)
      .map((m) => ({
        ...targets[m.target],
        confidence: m.confidence,
        locationHint: m.locationHint,
        box: Array.isArray(m.box) && m.box.length === 4 ? m.box : undefined,
      }));

    return NextResponse.json({ matches, usage });
  } catch (err) {
    const e = aiErrorResponse(err);
    return NextResponse.json(e.body, { status: e.status });
  }
}
