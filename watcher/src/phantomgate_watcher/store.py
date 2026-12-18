"""Supabase access for the watcher: read the watchlist, report what was seen.

Uses the service role key (SUPABASE_SERVICE_ROLE_KEY), which only workers hold: the
watchlist is private, because unregistered phantom names must not be published.
"""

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

    def _call(self, method: str, path: str, body: dict | None = None):
        req = urllib.request.Request(
            f"{self.url}/rest/v1/{path}", method=method, headers=self.headers,
            data=json.dumps(body).encode() if body is not None else None)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as e:
            # The response body can echo request data; report the status only.
            raise StoreError(f"Supabase {method} {path.split('?')[0]}: HTTP {e.code}") from None
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise StoreError(f"Supabase unreachable: {type(e).__name__}") from None

    def watchlist(self) -> list[dict]:
        return self._call("GET", "phantom_watchlist?select=ecosystem,name")

    def record(self, payload: dict) -> dict:
        return self._call("POST", "rpc/record_watch", {"p": payload})
