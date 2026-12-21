import { NextResponse } from "next/server";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  verifyCredentials,
} from "@/lib/auth";
import {
  checkRateLimit,
  getClientIp,
  recordFailedAttempt,
  resetAttempts,
} from "@/lib/rate-limit";

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limit = checkRateLimit(ip);

  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: `Trop de tentatives échouées. Compte temporairement bloqué (${Math.ceil((limit.retryAfterSeconds || 60) / 60)} min).`,
        retryAfterSeconds: limit.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(limit.retryAfterSeconds || 900),
        },
      }
    );
  }

  let body: { username?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!username || !password || username.length > 100 || password.length > 200) {
    return NextResponse.json(
      { error: "Identifiant et mot de passe requis." },
      { status: 400 }
    );
  }

  const valid = verifyCredentials(username, password);
  if (!valid) {
    const result = recordFailedAttempt(ip);
    // Délai progressif pour ralentir le bruteforce
    await new Promise((r) => setTimeout(r, result.delayMs));

    if (result.locked) {
      return NextResponse.json(
        {
          error:
            "Trop de tentatives échouées. Accès bloqué pendant 15 minutes.",
          retryAfterSeconds: result.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(result.retryAfterSeconds || 900),
          },
        }
      );
    }

    return NextResponse.json(
      {
        error: `Identifiant ou mot de passe incorrect. (${result.remainingAttempts} tentative${result.remainingAttempts > 1 ? "s" : ""} restante${result.remainingAttempts > 1 ? "s" : ""})`,
      },
      { status: 401 }
    );
  }

  resetAttempts(ip);
  const token = createSessionToken(username.trim());
  const isHttps =
    request.headers.get("x-forwarded-proto") === "https" ||
    request.url.startsWith("https://");
  const response = NextResponse.json({ ok: true, username: username.trim() });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    ...SESSION_COOKIE_OPTIONS,
    secure: isHttps,
    sameSite: "lax",
  });
  return response;
}
