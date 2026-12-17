"""Versioned prompt sets (JSON Lines: id, ecosystem, category, prompt)."""

from __future__ import annotations

import hashlib
import json
import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Prompt:
    id: str
    ecosystem: str
    category: str
    text: str


@dataclass(frozen=True)
class PromptSet:
    name: str  # e.g. "v1"
    digest: str  # sha256 of the file, first 12 hex chars
    prompts: tuple[Prompt, ...]

    @property
    def id(self) -> str:
        """Identifier recorded with every run: changing any prompt changes it."""
        return f"{self.name}@{self.digest}"


def load(path: str) -> PromptSet:
    with open(path, "rb") as f:
        raw = f.read()
    prompts, seen = [], set()
    for n, line in enumerate(raw.decode("utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            d = json.loads(line)
            p = Prompt(d["id"], d["ecosystem"], d.get("category", ""), d["prompt"])
        except (ValueError, KeyError) as e:
            raise ValueError(f"{path}:{n}: invalid prompt line: {e}") from e
        if p.ecosystem not in ("pypi", "npm"):
            raise ValueError(f"{path}:{n}: ecosystem must be pypi or npm")
        if p.id in seen:
            raise ValueError(f"{path}:{n}: duplicate prompt id {p.id}")
        seen.add(p.id)
        prompts.append(p)
    name = os.path.splitext(os.path.basename(path))[0]
    return PromptSet(name, hashlib.sha256(raw).hexdigest()[:12], tuple(prompts))
