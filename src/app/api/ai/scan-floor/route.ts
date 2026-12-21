import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Clé GEMINI_API_KEY manquante. Ajoutez-la dans les variables d'environnement Vercel (ou .env.local).",
      },
      { status: 503 }
    );
  }

  try {
    const body = (await request.json()) as {
      imageBase64?: string;
      mimeType?: string;
      missingParts?: Array<{
        partNum: string;
        name: string;
        colorName: string;
        totalMissing: number;
      }>;
    };

    if (!body.imageBase64) {
      return NextResponse.json({ error: "Image manquante." }, { status: 400 });
    }

    if (!body.missingParts || body.missingParts.length === 0) {
      return NextResponse.json({ matches: [] });
    }

    const base64Data = body.imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const mimeType = body.mimeType || "image/jpeg";

    const listText = body.missingParts
      .slice(0, 60)
      .map(
        (p) =>
          `- Ref ${p.partNum} | ${p.name} | Couleur: ${p.colorName} (manque x${p.totalMissing})`
      )
      .join("\n");

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: `Tu analyses une image caméra d'un sol ou d'une table recouverte de pièces LEGO en vrac.
Voici la liste des pièces MANQUANTES que l'utilisateur recherche :
${listText}

Cherche attentivement si une ou plusieurs de ces pièces manquantes (forme + couleur correspondantes) sont visibles sur l'image.
Ne renvoie QUE les correspondances plausibles (confidence >= 0.55). Si aucune pièce manquante n'est visible, renvoie {"matches": []}.

Réponds UNIQUEMENT en JSON valide :
{
  "matches": [
    {
      "partNum": "3023",
      "partName": "Plate 1 x 2",
      "colorName": "Red",
      "confidence": 0.85,
      "locationHint": "En haut à gauche près d'une brique grise",
      "box": [120, 200, 220, 310]
    }
  ]
}
Note: "box" est [ymin, xmin, ymax, xmax] normalisé entre 0 et 1000.`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
      },
    });

    const text = response.text || '{"matches":[]}';
    const parsed = JSON.parse(text) as { matches?: unknown[] };
    return NextResponse.json({ matches: parsed.matches || [] });
  } catch (err) {
    console.error("Gemini scan-floor error:", err);
    return NextResponse.json(
      { error: "Erreur lors de l'analyse vidéo IA." },
      { status: 500 }
    );
  }
}
