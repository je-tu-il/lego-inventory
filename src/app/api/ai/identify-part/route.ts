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
      setParts?: Array<{ partNum: string; name: string; colorName: string }>;
    };

    if (!body.imageBase64) {
      return NextResponse.json(
        { error: "Image manquante." },
        { status: 400 }
      );
    }

    const base64Data = body.imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const mimeType = body.mimeType || "image/jpeg";

    const partsContext =
      body.setParts && body.setParts.length > 0
        ? `\nVoici des pièces connues du set actuel (privilégie un match exact si la pièce correspond) :\n${body.setParts
            .slice(0, 80)
            .map((p) => `- ${p.partNum}: ${p.name} (${p.colorName})`)
            .join("\n")}`
        : "";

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
              text: `Tu es un expert en pièces LEGO (nomenclature Rebrickable / BrickLink).
Identifie la pièce LEGO principale sur cette photo.${partsContext}

Réponds UNIQUEMENT en JSON valide (sans markdown) avec ce format exact :
{
  "partNum": "numéro de pièce Rebrickable/LEGO ex: 3023",
  "name": "nom exact en anglais/français ex: Plate 1 x 2",
  "colorName": "couleur LEGO ex: Light Bluish Gray",
  "confidence": 0.92,
  "notes": "courte explication en français"
}`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
      },
    });

    const text = response.text || "{}";
    const parsed = JSON.parse(text);
    return NextResponse.json({ result: parsed });
  } catch (err) {
    console.error("Gemini identify-part error:", err);
    return NextResponse.json(
      { error: "Erreur lors de l'analyse IA de la photo." },
      { status: 500 }
    );
  }
}
