import { NextResponse } from "next/server";
import { Type, type Part } from "@google/genai";
import { aiErrorResponse, fetchImagePart, geminiJson, inlineImage, withResolution } from "@/lib/gemini";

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

const VERIFY_PROMPT = `You are an expert at checking LEGO pieces. For each candidate above you get a reference image (white background) and a zoomed crop of a pile photo where that piece was probably seen near the centre.
For each candidate decide if that EXACT piece is visible in its crop: same shape (length, stud count, profile, clips, holes, printing) AND same colour. A similar piece with another shape, size, shade, or printing is NOT a match: be strict.
Return one entry per candidate: candidate (number), seen (look ONLY at the crop: outline, proportions and colour of the piece, do not reuse the reference name), difference (the biggest visible difference in shape or colour with the reference beyond rotation and lighting, or "none"), match (true/false) and box_2d = [ymin, xmin, ymax, xmax] normalised 0-1000 relative to its own CROP, drawn tightly around the piece.`;

interface Crop {
  imageBase64: string;
  target: Target;
}

/** 2e passage : toutes les vérifications zoomées en UN seul appel (la clé gratuite est limitée en appels / minute) */
async function verifyCrops(crops: Crop[]) {
  const refs = await Promise.all(crops.map((c) => (c.target.imgUrl ? refImage(c.target.imgUrl) : null)));
  const parts: Part[] = [];
  crops.forEach((c, i) => {
    const t = c.target;
    parts.push({ text: `Candidate ${i}: ${t.name} — colour ${t.colorName} (part ${t.partNum}). Reference:` });
    if (refs[i]) parts.push(withResolution(refs[i]!, "MEDIUM"));
    parts.push({ text: `Crop ${i}:` }, withResolution(inlineImage(c.imageBase64), "MEDIUM"));
  });
  parts.push({ text: VERIFY_PROMPT });
  const { data, usage } = await geminiJson<{
    checks?: Array<{ candidate: number; match: boolean; box_2d?: number[] }>;
  }>(
    parts,
    {
      type: Type.OBJECT,
      properties: {
        checks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              candidate: { type: Type.INTEGER },
              // Décrire puis lister les différences AVANT de trancher réduit nettement les fausses alertes
              seen: { type: Type.STRING },
              difference: { type: Type.STRING },
              match: { type: Type.BOOLEAN },
              box_2d: { type: Type.ARRAY, items: { type: Type.INTEGER } },
            },
            required: ["candidate", "seen", "difference", "match", "box_2d"],
            propertyOrdering: ["candidate", "seen", "difference", "match", "box_2d"],
          },
        },
      },
      required: ["checks"],
    },
    1500
  );
  return {
    checks: (data.checks || []).map((c) => ({ candidate: c.candidate, match: !!c.match, box: validBox(c.box_2d) })),
    usage,
  };
}

/**
 * POST {imageBase64, targets} → retrouve les pièces cherchées dans une photo de vrac (une boîte par pièce)
 * POST {crops: [{imageBase64, target}]} → vérifie de près : cadre précis, élimine les fausses alertes
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    imageBase64?: string;
    targets?: Target[];
    crops?: Crop[];
  };
  if (body.crops?.length) {
    try {
      return NextResponse.json(await verifyCrops(body.crops.slice(0, 8)));
    } catch (err) {
      const e = aiErrorResponse(err);
      return NextResponse.json(e.body, { status: e.status });
    }
  }
  if (!body.imageBase64) {
    return NextResponse.json({ error: "Image manquante." }, { status: 400 });
  }
  const targets = (body.targets || []).slice(0, 8);
  if (targets.length === 0) {
    return NextResponse.json({ matches: [], error: "Choisissez au moins une pièce à chercher." });
  }

  try {
    const refs = await Promise.all(targets.map((t) => (t.imgUrl ? refImage(t.imgUrl) : null)));
    const parts: Part[] = [];
    targets.forEach((t, i) => {
      parts.push({ text: `Reference ${i}: ${t.name} — colour ${t.colorName} (part ${t.partNum})` });
      if (refs[i]) parts.push(withResolution(refs[i]!, "MEDIUM"));
    });
    parts.push({ text: "Pile photo:" });
    parts.push(withResolution(inlineImage(body.imageBase64), "HIGH"));
    parts.push({ text: SCAN_PROMPT });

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
      1200
    );

    const matches = (data.matches || [])
      .filter((m) => targets[m.target] && m.confidence >= 0.45)
      .map((m) => ({
        ...targets[m.target],
        target: m.target,
        confidence: m.confidence,
        locationHint: m.locationHint || "",
        box: validBox(m.box_2d),
      }))
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 12);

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
