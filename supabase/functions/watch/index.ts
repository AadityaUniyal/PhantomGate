// phantomgate watch: the scheduled watcher (DESIGN.md F4), run by pg_cron every 30 minutes.
//
// A TypeScript port of watcher/src/phantomgate_watcher: read the private watchlist, look each
// name up on PyPI or npm, and hand the result to record_watch(). It uses the service role key
// that Supabase injects into Edge Functions, so no secret is stored anywhere else.
//
// The endpoint needs no auth (verify_jwt off): a call can only trigger a watcher run, and a
// run is refused if another one started in the last COOLDOWN_MIN minutes, so calling it
// repeatedly cannot hammer the registries or flood watch_runs. The response and the logs carry
// counts and newly registered (now public) names only, never a watched name.

const VERSION = "0.2.0";
const USER_AGENT = `phantomgate-watcher/${VERSION}`;
const COOLDOWN_MIN = 20;
const WORKERS = 4;
const ATTEMPTS = 3;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type Name = { ecosystem: "pypi" | "npm"; name: string };
type Meta = Record<string, string | number>;
type Observation = { exists: boolean; meta?: Meta } | null; // null: the registry did not answer

// ---------- Supabase ----------

async function rest(method: string, path: string, body?: unknown): Promise<unknown> {
  const headers: Record<string, string> = {
    apikey: SERVICE_KEY,
    "Content-Type": "application/json",
    "User-Agent": USER_AGENT,
  };
  if (SERVICE_KEY.split(".").length === 3) headers.Authorization = `Bearer ${SERVICE_KEY}`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // The response body can echo request data; report the status only.
  if (!res.ok) throw new Error(`Supabase ${method} ${path.split("?")[0]}: HTTP ${res.status}`);
  return res.json();
}

// ---------- Registries (public metadata only; never downloads package files) ----------

function normalize(ecosystem: string, name: string): string {
  return ecosystem === "pypi" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name.toLowerCase();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** [status, body] for a 200/404/410 answer, or null when the registry could not answer. */
async function get(url: string, accept: string): Promise<[number, unknown] | null> {
  let status: number | null = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (attempt) {
      const base = 1000 * (status === 429 ? 8 : 1);
      await sleep(base * 2 ** (attempt - 1) * (0.5 + Math.random() / 2));
    }
    try {
      const res = await fetch(url, { headers: { Accept: accept, "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      status = res.status;
      if (status === 200) return [200, await res.json().catch(() => null)];
      await res.body?.cancel();
      if (status === 404 || status === 410) return [status, null];
    } catch {
      status = null;
    }
  }
  return null;
}

function clean(d: Record<string, unknown>): Meta {
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v !== null && v !== undefined && v !== "")) as Meta;
}

// deno-lint-ignore no-explicit-any
function pypiMeta(doc: any): Meta {
  const info = doc?.info ?? {};
  const uploads: string[] = Object.values(doc?.releases ?? {})
    // deno-lint-ignore no-explicit-any
    .flatMap((files: any) => (Array.isArray(files) ? files : []))
    .map((f) => f?.upload_time_iso_8601)
    .filter(Boolean)
    .sort();
  const urls: Record<string, string> = info.project_urls ?? {};
  const repo = Object.entries(urls).find(([k]) =>
    ["source", "source code", "repository", "code", "github"].includes(k.toLowerCase())
  )?.[1];
  return clean({ name: info.name, latest_version: info.version, registry_created_at: uploads[0], repository_url: repo });
}

// deno-lint-ignore no-explicit-any
function npmMeta(doc: any): Meta {
  let repo = doc?.repository;
  if (repo && typeof repo === "object") repo = repo.url;
  const maint = doc?.maintainers;
  return clean({
    name: doc?.name,
    latest_version: doc?.["dist-tags"]?.latest,
    registry_created_at: doc?.time?.created,
    maintainer_count: Array.isArray(maint) ? maint.length : undefined,
    repository_url: typeof repo === "string" ? repo : undefined,
  });
}

async function observe({ ecosystem, name }: Name): Promise<Observation> {
  if (ecosystem === "pypi") {
    const n = encodeURIComponent(normalize("pypi", name));
    // The simple index answers for every project, even one with no files yet.
    const got = await get(`https://pypi.org/simple/${n}/`, "application/vnd.pypi.simple.v1+json");
    if (!got) return null;
    if (got[0] !== 200) return { exists: false };
    const info = await get(`https://pypi.org/pypi/${n}/json`, "application/json");
    return { exists: true, meta: { name, ...(info && info[0] === 200 && info[1] ? pypiMeta(info[1]) : {}) } };
  }
  const escaped = encodeURIComponent(normalize("npm", name)).replace(/^%40/, "@");
  const got = await get(`https://registry.npmjs.org/${escaped}`, "application/json");
  if (!got) return null;
  if (got[0] !== 200) return { exists: false };
  return { exists: true, meta: { name, ...npmMeta(got[1]) } };
}

// ---------- The run ----------

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async () => {
  try {
    const since = new Date(Date.now() - COOLDOWN_MIN * 60_000).toISOString();
    const recent = (await rest("GET", `watch_runs?select=id&started_at=gte.${encodeURIComponent(since)}&limit=1`)) as unknown[];
    if (recent.length) return json({ skipped: `a run started in the last ${COOLDOWN_MIN} minutes` }, 429);

    const started = new Date().toISOString();
    const names = (await rest("GET", "phantom_watchlist?select=ecosystem,name")) as Name[];
    const seen = await pool(names, WORKERS, observe);

    const checked: Name[] = [];
    const registered: Record<string, unknown>[] = [];
    let errors = 0;
    names.forEach((n, i) => {
      const o = seen[i];
      if (o === null) errors++;
      else if (o.exists) registered.push({ ecosystem: n.ecosystem, name: n.name, ...o.meta }); // registry spelling wins
      else checked.push({ ecosystem: n.ecosystem, name: n.name });
    });

    const out = (await rest("POST", "rpc/record_watch", {
      p: { checked, registered, errors, started_at: started, worker: `phantomgate-watcher/${VERSION} edge` },
    })) as { checked?: number; registered?: unknown[] };

    const summary = {
      watched: names.length,
      unregistered: checked.length,
      newly_registered: registered.map((r) => `${r.ecosystem}:${r.name}`), // public from this moment
      errors,
      promoted: out.registered?.length ?? 0,
    };
    console.log(JSON.stringify(summary));
    return json(summary);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown error";
    console.error(msg);
    return json({ error: msg }, 500);
  }
});
