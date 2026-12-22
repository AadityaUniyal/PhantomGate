// POST /api/check — verdicts for up to MAX_PACKAGES packages.
//
// A package PhantomGate has analysed returns its stored verdict. Any other package gets a live
// existence check against its registry: existence only, never an invented verdict. The response
// does not say whether a name is on the private watchlist; the database does not let it know.

import { getVerdicts, registryExists } from "@/lib/data";
import { MAX_PACKAGES } from "@/lib/manifest";
import { isEcosystem, isValidName, normalize, type Ecosystem } from "@/lib/names";
import { clientIp, createLimiter, limitHeaders } from "@/lib/rate-limit";
import type { CheckResult } from "@/lib/types";

const MAX_BODY_BYTES = 32 * 1024;
const REGISTRY_CONCURRENCY = 8;

// Each check can fan out to 50 registry lookups, so the limits protect PyPI and npm as much as us.
// Per caller: 20 checks a minute is far above what a person pasting manifests needs.
// Per instance: a ceiling on everyone together, in case many addresses are used at once.
const perClient = createLimiter({ limit: 20, windowMs: 60_000 });
const perInstance = createLimiter({ limit: 300, windowMs: 60_000, maxKeys: 1 });

export async function POST(request: Request) {
  const client = perClient.hit(clientIp(request.headers));
  if (!client.ok) return tooMany(client);
  const instance = perInstance.hit("all");
  if (!instance.ok) return tooMany(instance);

  // Refuse an oversized body from its declared length before reading it, then check what arrived.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return error(413, "Request too large");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return error(413, "Request too large");

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return error(400, "Body must be JSON");
  }
  const list = (body as { packages?: unknown })?.packages;
  if (!Array.isArray(list) || list.length === 0) return error(400, "Send { packages: [{ ecosystem, name }] }");
  if (list.length > MAX_PACKAGES) return error(400, `At most ${MAX_PACKAGES} packages per check`);

  const refs: { ecosystem: Ecosystem; name: string; normalized: string }[] = [];
  for (const item of list) {
    const { ecosystem, name } = (item ?? {}) as { ecosystem?: unknown; name?: unknown };
    if (typeof ecosystem !== "string" || typeof name !== "string" || !isEcosystem(ecosystem) || !isValidName(ecosystem, name)) {
      return error(400, "Each package needs a valid ecosystem (pypi or npm) and name");
    }
    refs.push({ ecosystem, name, normalized: normalize(ecosystem, name) });
  }

  // The same package listed twice (requests, Requests, python_requests…) is looked up once.
  const unique = [...new Map(refs.map((r) => [`${r.ecosystem}:${r.normalized}`, r])).values()];

  const stored = await getVerdicts(unique);
  const byKey = new Map((stored ?? []).map((s) => [`${s.ecosystem}:${s.normalized_name}`, s.verdict]));

  const results: CheckResult[] = await mapLimit(unique, REGISTRY_CONCURRENCY, async (r) => {
    const verdict = byKey.get(`${r.ecosystem}:${r.normalized}`);
    if (verdict) return { ecosystem: r.ecosystem, name: r.name, status: "analysed", level: verdict.level, score: verdict.score };
    const lookup = await registryExists(r.ecosystem, r.name);
    if ("error" in lookup) return { ecosystem: r.ecosystem, name: r.name, status: "error" };
    return { ecosystem: r.ecosystem, name: r.name, status: lookup.exists ? "exists" : "missing" };
  });

  return Response.json(
    { results, service: stored === undefined ? "unavailable" : "ok" },
    { headers: { "Cache-Control": "no-store", ...limitHeaders(client) } },
  );
}

function tooMany(r: ReturnType<typeof perClient.hit>) {
  const seconds = Math.max(1, Math.ceil(r.resetMs / 1000));
  return Response.json(
    { error: `Too many checks. Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`, retryAfter: seconds },
    { status: 429, headers: { "Cache-Control": "no-store", ...limitHeaders(r) } },
  );
}

function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
