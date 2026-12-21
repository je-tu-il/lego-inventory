import crypto from "crypto";

export const SESSION_COOKIE_NAME = "lego_inv_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 jours

// Hash scrypt salé par défaut pour l'utilisateur autorisé (Azer)
const DEFAULT_USERNAME = "Azer";
const DEFAULT_PASSWORD_HASH =
  "b7f9e2a14c8d30f5a6e19b2c4d7f8a03:d412bf06ad10dc22ce70f26da26ee686f2ca6dc73de9e09e937dcae0e58176dd73ef95f24d63ab761feb3b93deedcd71380da9b36679e79972d9dc803969a0e7";

export function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET ||
    "lego-inventory-default-secret-change-in-vercel-env-2026"
  );
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    // Compare quand même avec bufA pour éviter de fuiter la longueur par timing
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyCredentials(username: string, password: string): boolean {
  const expectedUser = process.env.AUTH_USERNAME || DEFAULT_USERNAME;
  const userMatches = timingSafeStringEqual(username.trim(), expectedUser);

  // Si AUTH_PASSWORD est défini en env var, comparaison en temps constant
  if (process.env.AUTH_PASSWORD) {
    const passMatches = timingSafeStringEqual(password, process.env.AUTH_PASSWORD);
    return userMatches && passMatches;
  }

  // Sinon vérification via le hash scrypt salé
  const [salt, storedHex] = DEFAULT_PASSWORD_HASH.split(":");
  const derivedHex = crypto.scryptSync(password, salt, 64).toString("hex");
  const passMatches = timingSafeStringEqual(derivedHex, storedHex);

  return userMatches && passMatches;
}

export function createSessionToken(username: string): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = Buffer.from(JSON.stringify({ u: username, exp })).toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionTokenNode(token: string): { username: string } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expectedSig = crypto
      .createHmac("sha256", getAuthSecret())
      .update(payload)
      .digest("base64url");
    if (!timingSafeStringEqual(sig, expectedSig)) return null;

    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as { u: string; exp: number };
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return { username: decoded.u };
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
  maxAge: SESSION_TTL_SECONDS,
};
