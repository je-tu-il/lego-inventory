// Vérification de token compatible Edge Runtime (Web Crypto API) pour Next.js Middleware

export const SESSION_COOKIE_NAME = "lego_inv_session";

function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET ||
    "lego-inventory-default-secret-change-in-vercel-env-2026"
  );
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function verifySessionTokenEdge(token: string): Promise<boolean> {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(getAuthSecret()),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const sigBytes = base64UrlToUint8Array(sig);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      encoder.encode(payload)
    );
    if (!valid) return false;

    const jsonStr = new TextDecoder().decode(base64UrlToUint8Array(payload));
    const decoded = JSON.parse(jsonStr) as { u?: string; exp?: number };
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      return false;
    }
    return Boolean(decoded.u);
  } catch {
    return false;
  }
}
