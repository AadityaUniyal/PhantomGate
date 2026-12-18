"""Supabase access for the analyzer worker (service role only)."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

from . import USER_AGENT


class StoreError(Exception):
    pass


class Supabase:
    def __init__(self, url: str, key: str):
        self.url = url.rstrip("/")
        self.headers = {"apikey": key, "Content-Type": "application/json", "User-Agent": USER_AGENT}
        if key.count(".") == 2:  # legacy JWT service_role key
            self.headers["Authorization"] = f"Bearer {key}"

    @classmethod
    def from_env(cls) -> Supabase | None:
        url, key = os.environ.get("SUPABASE_URL", ""), os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
        return cls(url, key) if url and key else None

    def rpc(self, fn: str, args: dict):
        req = urllib.request.Request(f"{self.url}/rest/v1/rpc/{fn}", method="POST", headers=self.headers,
                                     data=json.dumps(args).encode())
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                body = resp.read()
                return json.loads(body) if body else None
        except urllib.error.HTTPError as e:
            raise StoreError(f"Supabase rpc {fn}: HTTP {e.code}") from None
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise StoreError(f"Supabase unreachable: {type(e).__name__}") from None

    def claim(self, worker: str, limit: int) -> list[dict]:
        return self.rpc("claim_jobs", {"p_worker": worker, "p_kinds": ["static"], "p_limit": limit}) or []

    def record(self, payload: dict) -> dict:
        return self.rpc("record_analysis", {"p": payload})

    def fail(self, job_id: int, error: str) -> None:
        self.rpc("fail_job", {"p_id": job_id, "p_error": error[:500]})

    def requeue_stale(self) -> int:
        return self.rpc("requeue_stale_jobs", {}) or 0
