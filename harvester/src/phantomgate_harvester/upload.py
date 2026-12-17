"""Send a harvest run to Supabase through the service-role-only ingest_harvest() function.

Credentials come from the environment and are never written anywhere:
  SUPABASE_URL                 https://<project>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY    service_role / sb_secret_ key (keep it out of git and logs)
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

from . import USER_AGENT
from .extract import normalize


def payload(meta: dict, hits: list[dict], include_imports: bool, claims: dict | None = None) -> dict:
    """`claims` maps (ecosystem, normalized name) to claims.Claim; names without one stay 'unknown'."""
    named = {(h["ecosystem"], h["name"]) for h in hits}
    claim_rows = []
    for eco, name in sorted(named):
        cl = (claims or {}).get((eco, normalize(eco, name)))
        if cl is not None:
            claim_rows.append({"ecosystem": eco, "name": name, "status": cl.status})
    return {
        "run_key": meta["run_key"],
        "model": meta["model"],
        "model_digest": meta.get("model_digest"),
        "prompt_set": meta["prompt_set"],
        "temperature": meta.get("temperature"),
        "samples": meta.get("samples", 0),
        "started_at": meta.get("started_at"),
        "finished_at": meta.get("finished_at"),
        "options": {**meta.get("options", {}), "evidence": "install+manifest" + ("+npm-imports" if include_imports else "")},
        "hits": hits,
        "claims": claim_rows,
    }


def as_sql(p: dict) -> str:
    """A statement for the SQL editor, using dollar quoting so names need no escaping."""
    body = json.dumps(p, ensure_ascii=False)
    tag = "harvest"
    while f"${tag}$" in body:
        tag += "_"
    return f"select public.ingest_harvest(${tag}${body}${tag}$::jsonb);"


def send(p: dict) -> dict:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        raise SystemExit("set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (never commit the key), or use --sql")
    headers = {"apikey": key, "Content-Type": "application/json", "User-Agent": USER_AGENT}
    if key.count(".") == 2:  # legacy JWT service_role key
        headers["Authorization"] = f"Bearer {key}"
    req = urllib.request.Request(
        f"{url}/rest/v1/rpc/ingest_harvest",
        data=json.dumps({"p_run": p}).encode(),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"upload failed: HTTP {e.code}: {e.read().decode(errors='replace')[:300]}") from e
