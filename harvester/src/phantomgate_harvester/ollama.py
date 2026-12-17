"""Minimal client for a local Ollama server (https://github.com/ollama/ollama/blob/main/docs/api.md)."""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from dataclasses import dataclass


class OllamaError(RuntimeError):
    pass


@dataclass
class Generation:
    text: str
    eval_count: int
    done_reason: str
    duration_ms: int


class Ollama:
    def __init__(self, base_url: str = "http://127.0.0.1:11434", timeout: float = 900):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def _post(self, path: str, body: dict) -> dict:
        req = urllib.request.Request(
            self.base_url + path,
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as e:
            raise OllamaError(f"{path}: HTTP {e.code}: {e.read().decode(errors='replace')[:300]}") from e
        except (urllib.error.URLError, TimeoutError) as e:
            raise OllamaError(f"cannot reach Ollama at {self.base_url}: {e}") from e

    def show(self, model: str) -> dict:
        """Model details: digest is not here, but capabilities (e.g. 'thinking') are."""
        return self._post("/api/show", {"model": model})

    def digest(self, model: str) -> str | None:
        req = urllib.request.Request(self.base_url + "/api/tags")
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                tags = json.load(resp)
        except (urllib.error.URLError, TimeoutError) as e:
            raise OllamaError(f"cannot reach Ollama at {self.base_url}: {e}") from e
        for m in tags.get("models", []):
            if m.get("name") == model or m.get("model") == model:
                return m.get("digest")
        raise OllamaError(f"model {model!r} is not installed (ollama pull {model})")

    def chat(
        self,
        model: str,
        prompt: str,
        *,
        temperature: float,
        max_tokens: int,
        seed: int,
        system: str | None = None,
        think: bool | None = None,
    ) -> Generation:
        messages = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]
        body: dict = {
            "model": model,
            "messages": messages,
            "stream": False,
            "options": {"temperature": temperature, "num_predict": max_tokens, "seed": seed},
        }
        if think is not None:
            body["think"] = think
        start = time.monotonic()
        r = self._post("/api/chat", body)
        return Generation(
            text=r.get("message", {}).get("content", ""),
            eval_count=int(r.get("eval_count") or 0),
            done_reason=r.get("done_reason", ""),
            duration_ms=int((time.monotonic() - start) * 1000),
        )
