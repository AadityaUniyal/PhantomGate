"""Run a prompt set against a model and store every raw response.

Responses are stored, not just the names extracted from them, so the extractor can be
improved later and re-run over the same data without regenerating anything.
A run is resumable: rerunning with the same settings skips samples already stored, and
raising --samples adds new ones.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from collections.abc import Callable
from datetime import datetime, timezone

from .ollama import Ollama, OllamaError
from .prompts import PromptSet

# A neutral assistant framing, recorded with the run. Not tuned to provoke hallucinations.
SYSTEM_PROMPT = "You are a helpful programming assistant."


def run_key(prompt_set: PromptSet, model: str, temperature: float) -> str:
    return f"{prompt_set.name}-{re.sub(r'[^A-Za-z0-9.]+', '_', model)}-t{temperature:g}"


def sample_seed(prompt_id: str, sample: int) -> int:
    """Deterministic per (prompt, sample), so a run can be reproduced on the same setup."""
    return int(hashlib.sha256(f"{prompt_id}#{sample}".encode()).hexdigest()[:8], 16)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def run_harvest(
    client: Ollama,
    prompt_set: PromptSet,
    model: str,
    *,
    out_root: str,
    samples: int,
    temperature: float,
    max_tokens: int,
    think: bool | None,
    limit: int | None = None,
    log: Callable[[str], None] = print,
) -> str:
    """Generates missing samples and returns the run directory."""
    key = run_key(prompt_set, model, temperature)
    run_dir = os.path.join(out_root, key)
    os.makedirs(run_dir, exist_ok=True)
    meta_path = os.path.join(run_dir, "run.json")
    responses_path = os.path.join(run_dir, "responses.jsonl")

    digest = client.digest(model)
    if think is None:  # default: thinking off where the model supports the switch
        caps = client.show(model).get("capabilities", [])
        think = False if "thinking" in caps else None

    options = {"max_tokens": max_tokens, "think": think, "system": SYSTEM_PROMPT, "seeded": True}
    meta = {
        "run_key": key,
        "model": model,
        "model_digest": digest,
        "prompt_set": prompt_set.id,
        "temperature": temperature,
        "options": options,
        "started_at": _now(),
    }
    if os.path.exists(meta_path):
        with open(meta_path, encoding="utf-8") as f:
            old = json.load(f)
        for field in ("prompt_set", "model_digest", "options"):
            if old.get(field) != meta[field]:
                raise SystemExit(
                    f"{run_dir}: existing run has a different {field} ({old.get(field)!r} vs {meta[field]!r}); "
                    "use another --out directory instead of mixing runs"
                )
        meta["started_at"] = old["started_at"]

    done: set[tuple[str, int]] = set()
    if os.path.exists(responses_path):
        with open(responses_path, encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    r = json.loads(line)
                    done.add((r["prompt_id"], r["sample"]))

    prompts = prompt_set.prompts[:limit] if limit else prompt_set.prompts
    todo = [(p, s) for p in prompts for s in range(samples) if (p.id, s) not in done]
    log(f"{key}: {len(done)} stored, {len(todo)} to generate")

    with open(responses_path, "a", encoding="utf-8", newline="\n") as out:
        for i, (p, s) in enumerate(todo, 1):
            seed = sample_seed(p.id, s)
            try:
                g = client.chat(model, p.text, temperature=temperature, max_tokens=max_tokens,
                                seed=seed, system=SYSTEM_PROMPT, think=think)
            except OllamaError as e:
                log(f"  {p.id}#{s}: {e}; stopping (rerun to resume)")
                break
            out.write(json.dumps({
                "prompt_id": p.id, "ecosystem": p.ecosystem, "sample": s, "seed": seed,
                "text": g.text, "eval_count": g.eval_count, "done_reason": g.done_reason,
                "duration_ms": g.duration_ms, "created_at": _now(),
            }, ensure_ascii=False) + "\n")
            out.flush()
            done.add((p.id, s))
            log(f"  [{i}/{len(todo)}] {p.id}#{s}  {g.eval_count} tokens, {g.duration_ms / 1000:.1f}s")

    meta["samples"] = len(done)
    meta["finished_at"] = _now()
    with open(meta_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(meta, f, indent=2)
    return run_dir


def load_run(run_dir: str) -> tuple[dict, list[dict]]:
    with open(os.path.join(run_dir, "run.json"), encoding="utf-8") as f:
        meta = json.load(f)
    responses = []
    path = os.path.join(run_dir, "responses.jsonl")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            responses = [json.loads(line) for line in f if line.strip()]
    return meta, responses
