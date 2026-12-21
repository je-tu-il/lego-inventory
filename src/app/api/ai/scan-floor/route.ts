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

// Les images de référence ne changent jamais : on les garde en mémoire
const g = globalThis as unknown as { __bvRefImages?: Map<string, Promise<Part | null>> };
const refCache = (g.__bvRefImages ??= new Map<string, Promise<Part | null>>());
function refImage(url: string) {
  let p = refCache.get(url);
  if (!p) {
    p = fetchImagePart(url);
    refCache.set(url, p);
    p.then((r: Part | null) => !r && refCache.delete(url));
  }
  return p;
}

const SCAN_PROMPT = `You are an expert at spotting LEGO pieces.
The numbered reference images above (white background) show the pieces to find. Then comes a photo of a pile of LEGO pieces.
Find every visible instance of the reference pieces in the pile photo.
A match needs the SAME shape (size, stud count, profile, holes, slopes, printing) AND the SAME colour (transparent vs opaque matters, dark vs light shades matter).
Partly hidden pieces count only if clearly identifiable. Never match a similar piece of another size or colour.
For each match give: target (reference number), confidence 0-1, box_2d = [ymin, xmin, ymax, xmax] normalised 0-1000, drawn TIGHTLY around that single piece only, and locationHint = a very short position hint in French (e.g. "en haut à gauche, sous la plaque rouge").
At most 12 matches, only confidence >= 0.45. If nothing matches, return an empty list.`;

const REFINE_PROMPT = `You are an expert at spotting LEGO pieces.
The reference image above shows ONE piece to find. The second image is a zoomed crop of a pile photo where this piece was probably detected.
Is that exact piece (same shape AND same colour) visible in the crop? If yes, return one match with target 0, a confidence 0-1 and box_2d = [ymin, xmin, ymax, xmax] normalised 0-1000 relative to the CROP, drawn tightly around the piece, with locationHint "". If the piece is not there or you are unsure, return an empty list.`;

/**
 * POST {imageBase64, targets, refine?}
 *  - scan normal : retrouve les pièces cherchées dans une photo de vrac (une boîte par pièce)
 *  - refine      : vérifie une seule pièce sur une image zoomée → boîte précise, élimine les fausses alertes
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    imageBase64?: string;
    targets?: Target[];
    refine?: boolean;
  };
  if (!body.imageBase64) {
    return NextResponse.json({ error: "Image manquante." }, { status: 400 });
  }
  const refine = !!body.refine;
  const targets = (body.targets || []).slice(0, refine ? 1 : 8);
  if (targets.length === 0) {
    return NextResponse.json({ matches: [], error: "Choisissez au moins une pièce à chercher." });
  }

  try {
    const refs = await Promise.all(targets.map((t) => (t.imgUrl ? refImage(t.imgUrl) : null)));
    const parts: Part[] = [];
    targets.forEach((t, i) => {
      parts.push({ text: `Reference ${i}: ${t.name} — colour ${t.colorName} (part ${t.partNum})` });
      if (refs[i]) parts.push(refs[i]!);
    });
    parts.push({ text: refine ? "Zoomed crop:" : "Pile photo:" });
    parts.push(inlineImage(body.imageBase64));
    parts.push({ text: refine ? REFINE_PROMPT : SCAN_PROMPT });

    const { data, usage } = await geminiJson<{
      matches?: Array<{ target: number; confidence: number; locationHint?: string; box_2d?: number[] }>;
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
                box_2d: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                confidence: { type: Type.NUMBER },
                locationHint: { type: Type.STRING },
              },
              required: ["target", "box_2d", "confidence"],
              propertyOrdering: ["target", "box_2d", "confidence", "locationHint"],
            },
          },
        },
        required: ["matches"],
      },
      refine ? 200 : 900
    );

    const minConf = refine ? 0.5 : 0.45;
    const matches = (data.matches || [])
      .filter((m) => targets[m.target] && m.confidence >= minConf)
      .map((m) => ({
        ...targets[m.target],
        target: m.target,
        confidence: m.confidence,
        locationHint: m.locationHint || "",
        box: validBox(m.box_2d),
      }))
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, refine ? 1 : 12);

    return NextResponse.json({ matches, usage });
  } catch (err) {
    const e = aiErrorResponse(err);
    return NextResponse.json(e.body, { status: e.status });
  }
}

function validBox(b?: number[]) {
  if (!Array.isArray(b) || b.length !== 4) return undefined;
  const [y0, x0, y1, x1] = b.map((v) => Math.max(0, Math.min(1000, Number(v) || 0)));
  if (y1 - y0 < 3 || x1 - x0 < 3) return undefined;
  return [y0, x0, y1, x1];
}
