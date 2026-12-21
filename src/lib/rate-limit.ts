interface AttemptRecord {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number | null;
}

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

// En mémoire par instance (complété par délai progressif côté serveur)
const attemptsMap = new Map<string, AttemptRecord>();

function cleanupExpired(now: number) {
  if (attemptsMap.size > 2000) {
    for (const [key, rec] of attemptsMap.entries()) {
      const expiredLock = !rec.lockedUntil || rec.lockedUntil < now;
      const expiredWindow = now - rec.firstFailureAt > WINDOW_MS;
      if (expiredLock && expiredWindow) {
        attemptsMap.delete(key);
      }
    }
  }
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") || "unknown";
}

export function checkRateLimit(ip: string): {
  allowed: boolean;
  retryAfterSeconds?: number;
  remainingAttempts: number;
} {
  const now = Date.now();
  cleanupExpired(now);

  const rec = attemptsMap.get(ip);
  if (!rec) {
    return { allowed: true, remainingAttempts: MAX_ATTEMPTS };
  }

  if (rec.lockedUntil && now < rec.lockedUntil) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((rec.lockedUntil - now) / 1000),
      remainingAttempts: 0,
    };
  }

  if (now - rec.firstFailureAt > WINDOW_MS) {
    attemptsMap.delete(ip);
    return { allowed: true, remainingAttempts: MAX_ATTEMPTS };
  }

  return {
    allowed: true,
    remainingAttempts: Math.max(0, MAX_ATTEMPTS - rec.failures),
  };
}

export function recordFailedAttempt(ip: string): {
  locked: boolean;
  retryAfterSeconds?: number;
  delayMs: number;
  remainingAttempts: number;
} {
  const now = Date.now();
  const existing = attemptsMap.get(ip);

  if (!existing || now - existing.firstFailureAt > WINDOW_MS) {
    attemptsMap.set(ip, {
      failures: 1,
      firstFailureAt: now,
      lockedUntil: null,
    });
    return {
      locked: false,
      delayMs: 500,
      remainingAttempts: MAX_ATTEMPTS - 1,
    };
  }

  const failures = existing.failures + 1;
  const locked = failures >= MAX_ATTEMPTS;
  const lockedUntil = locked ? now + LOCKOUT_MS : null;

  attemptsMap.set(ip, {
    failures,
    firstFailureAt: existing.firstFailureAt,
    lockedUntil,
  });

  // Délai exponentiel anti-bruteforce (500ms, 1s, 2s, 4s...)
  const delayMs = Math.min(4000, 500 * Math.pow(2, failures - 1));

  return {
    locked,
    retryAfterSeconds: locked ? Math.ceil(LOCKOUT_MS / 1000) : undefined,
    delayMs,
    remainingAttempts: Math.max(0, MAX_ATTEMPTS - failures),
  };
}

export function resetAttempts(ip: string): void {
  attemptsMap.delete(ip);
}
