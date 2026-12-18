// A fixed-window rate limiter kept in memory.
//
// Scope, honestly: each server instance keeps its own counters, so with N warm instances a client
// can get up to N× the limit, and a cold start resets them. That is enough to stop one script from
// hammering a single instance; the Vercel Firewall rule on /api/check is the global layer.
//
// Fixed windows allow a burst of up to 2× the limit across a window boundary. That is acceptable
// here and keeps the state to one counter per key.

export type LimitResult = { ok: boolean; limit: number; remaining: number; resetMs: number };

type Window = { start: number; count: number };

export function createLimiter({
  limit,
  windowMs,
  maxKeys = 10_000,
  now = Date.now,
}: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}) {
  const windows = new Map<string, Window>();

  function prune(t: number) {
    for (const [key, w] of windows) if (t - w.start >= windowMs) windows.delete(key);
    // Still full (many distinct keys inside one window): drop the oldest. Map keeps insertion order.
    while (windows.size >= maxKeys) windows.delete(windows.keys().next().value as string);
  }

  return {
    hit(key: string): LimitResult {
      const t = now();
      let w = windows.get(key);
      if (!w || t - w.start >= windowMs) {
        if (!w && windows.size >= maxKeys) prune(t);
        windows.delete(key); // re-insert so the newest window sits last
        w = { start: t, count: 0 };
        windows.set(key, w);
      }
      const resetMs = w.start + windowMs - t;
      if (w.count >= limit) return { ok: false, limit, remaining: 0, resetMs };
      w.count++;
      return { ok: true, limit, remaining: limit - w.count, resetMs };
    },
    size: () => windows.size,
  };
}

/** The caller's IP as Vercel reports it. Vercel overwrites X-Forwarded-For, so clients can't spoof it there. */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}

/** Standard rate-limit response headers (IETF draft "RateLimit header fields"). */
export function limitHeaders(r: LimitResult): Record<string, string> {
  const reset = String(Math.max(1, Math.ceil(r.resetMs / 1000)));
  return {
    "RateLimit-Limit": String(r.limit),
    "RateLimit-Remaining": String(r.remaining),
    "RateLimit-Reset": reset,
    ...(r.ok ? {} : { "Retry-After": reset }),
  };
}
