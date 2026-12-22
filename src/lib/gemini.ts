import { GoogleGenAI, ThinkingLevel, type GenerateContentParameters, type Part, type PartMediaResolutionLevel, type Schema } from "@google/genai";

/**
 * Appel Gemini optimisé coût / vitesse :
 *  - modèle Flash-Lite (configurable via GEMINI_MODEL)
 *  - "réflexion" au minimum : plus rapide, presque pas de tokens de réflexion
 *  - réponse JSON forcée par schéma (pas de texte inutile)
 */
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export class MissingKeyError extends Error {}

export interface GeminiUsage {
  inputTokens: number;
  outputTokens: number;
  ms: number;
  model: string;
}

export async function geminiJson<T>(
  parts: Part[],
  schema: Schema,
  maxOutputTokens = 512
): Promise<{ data: T; usage: GeminiUsage }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new MissingKeyError("GEMINI_API_KEY manquante");
  const ai = new GoogleGenAI({ apiKey });
  const t0 = Date.now();
  const request: GenerateContentParameters = {
    model: GEMINI_MODEL,
    contents: [{ role: "user", parts }],
    config: {
      responseMimeType: "application/json",
      responseSchema: schema,
      maxOutputTokens,
      temperature: 0.1,
      thinkingConfig: GEMINI_MODEL.includes("2.5")
        ? { thinkingBudget: 0 }
        : { thinkingLevel: ThinkingLevel.MINIMAL },
      abortSignal: AbortSignal.timeout(30_000),
    },
  };
  const response = await ai.models.generateContent(request).catch(async (err) => {
    // Google surchargé (fréquent, très court) : une seule nouvelle tentative
    if (!/UNAVAILABLE|high demand/i.test(String(err?.message))) throw err;
    await new Promise((r) => setTimeout(r, 1200));
    return ai.models.generateContent(request);
  });
  const usage: GeminiUsage = {
    inputTokens: response.usageMetadata?.promptTokenCount || 0,
    outputTokens:
      (response.usageMetadata?.candidatesTokenCount || 0) +
      (response.usageMetadata?.thoughtsTokenCount || 0),
    ms: Date.now() - t0,
    model: GEMINI_MODEL,
  };
  const data = JSON.parse(response.text || "{}") as T;
  return { data, usage };
}

export function inlineImage(dataUrlOrBase64: string, mimeType = "image/jpeg"): Part {
  const m = /^data:(image\/[\w+.-]+);base64,/.exec(dataUrlOrBase64);
  return {
    inlineData: {
      mimeType: m ? m[1] : mimeType,
      data: dataUrlOrBase64.replace(/^data:image\/[\w+.-]+;base64,/, ""),
    },
  };
}

/** Finesse de lecture d'une image (gemini 3+) : MEDIUM = ~2x moins de tokens que HIGH */
export function withResolution(part: Part, level: "LOW" | "MEDIUM" | "HIGH"): Part {
  if (GEMINI_MODEL.includes("2.5")) return part;
  return { ...part, mediaResolution: { level: `MEDIA_RESOLUTION_${level}` as PartMediaResolutionLevel } };
}

/** Télécharge une image de référence (pièce LEGO) pour la donner à l'IA */
export async function fetchImagePart(url: string): Promise<Part | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(url, { signal: ctrl.signal, cache: "force-cache" });
    clearTimeout(t);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 1_500_000) return null;
    const mimeType = res.headers.get("content-type")?.split(";")[0] || "image/jpeg";
    if (!mimeType.startsWith("image/")) return null;
    return { inlineData: { mimeType, data: buf.toString("base64") } };
  } catch {
    return null;
  }
}

export function aiErrorResponse(err: unknown) {
  if (err instanceof MissingKeyError) {
    return {
      status: 503,
      body: {
        error:
          "IA non configurée : ajoutez GEMINI_API_KEY dans le fichier .env.local du serveur (clé gratuite sur aistudio.google.com/apikey), puis relancez.",
        code: "NO_KEY",
      },
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  console.error("Gemini error:", msg);
  if (/quota|429|RESOURCE_EXHAUSTED/i.test(msg)) {
    return { status: 429, body: { error: "Limite de la clé gratuite atteinte (15 analyses par minute). Attendez une minute.", code: "QUOTA" } };
  }
  if (/API key not valid|API_KEY_INVALID|401|403/i.test(msg)) {
    return { status: 401, body: { error: "Clé GEMINI_API_KEY invalide.", code: "BAD_KEY" } };
  }
  if (/no longer available|NOT_FOUND/i.test(msg)) {
    return {
      status: 502,
      body: { error: `Le modèle IA « ${GEMINI_MODEL} » n'existe plus chez Google : changez GEMINI_MODEL dans .env.local.`, code: "BAD_MODEL" },
    };
  }
  if (/UNAVAILABLE|503|high demand|aborted|timeout/i.test(msg)) {
    return { status: 503, body: { error: "L'IA de Google est surchargée. Réessayez dans quelques secondes.", code: "BUSY" } };
  }
  return { status: 500, body: { error: "Erreur de l'analyse IA. Réessayez.", code: "AI_ERROR" } };
}
