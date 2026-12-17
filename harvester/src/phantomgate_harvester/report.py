"""Turn stored responses into phantom candidates and recurrence statistics."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from .claims import BLOCKED, STATUSES, Claim
from .extract import Mention, extract, normalize
from .registry import npm_scope

Key = tuple[str, str]


@dataclass
class Candidate:
    ecosystem: str
    name: str  # as first written by a model
    responses: int = 0  # responses that mention it (once per response)
    prompts: set[str] = field(default_factory=set)
    models: set[str] = field(default_factory=set)
    kinds: set[str] = field(default_factory=set)
    per_prompt: dict[tuple[str, str], int] = field(default_factory=dict)  # (run, prompt) -> responses

    @property
    def strong(self) -> bool:
        return bool(self.kinds & {"install", "manifest"})

    @property
    def key(self) -> Key:
        return (self.ecosystem, normalize(self.ecosystem, self.name))

    @property
    def scope(self) -> str:
        return npm_scope(self.name) if self.ecosystem == "npm" else ""

    @property
    def max_repeat(self) -> int:
        """Most samples of a single prompt (in one run) that produced this name."""
        return max(self.per_prompt.values(), default=0)


@dataclass
class ModelStats:
    model: str
    responses: int = 0
    with_packages: int = 0
    mentions: int = 0  # strong mentions with a known registry answer
    phantom_mentions: int = 0
    responses_with_phantom: int = 0

    @property
    def phantom_rate(self) -> float:
        return self.phantom_mentions / self.mentions if self.mentions else 0.0


@dataclass
class Analysis:
    runs: list[dict]
    models: dict[str, ModelStats]
    phantoms: dict[Key, Candidate]  # strong evidence, not on the registry
    weak_phantoms: dict[Key, Candidate]  # imports only, not on the registry
    unresolved: set[Key]
    hits: dict[str, list[dict]]  # run_key -> upload rows
    scopes: dict[str, bool | None] = field(default_factory=dict)  # npm scope -> held by someone?
    claims: dict[Key, Claim] = field(default_factory=dict)  # who could register each name (claims.py)
    pypi_similarity: str = "not checked"

    def scope_owned(self, c: Candidate) -> bool | None:
        """True when the candidate's npm scope is already held, so outsiders cannot publish it.
        None for unscoped names and for scopes that were not (or could not be) checked."""
        return self.scopes.get(c.scope) if c.scope else None

    def scoped_summary(self) -> dict[str, int]:
        out = {"scoped": 0, "owned": 0, "unclaimed": 0, "unknown": 0}
        for c in self.phantoms.values():
            if not c.scope:
                continue
            out["scoped"] += 1
            owned = self.scope_owned(c)
            out["unknown" if owned is None else "owned" if owned else "unclaimed"] += 1
        return out

    def claim(self, c: Candidate) -> Claim | None:
        return self.claims.get(c.key)

    def blocked(self, c: Candidate) -> bool:
        """True when a registry rule stops outsiders from publishing this name."""
        cl = self.claim(c)
        return cl.blocked if cl else self.scope_owned(c) is True

    def claim_summary(self) -> dict[str, int]:
        out = dict.fromkeys(STATUSES, 0)
        for c in self.phantoms.values():
            cl = self.claim(c)
            if cl:
                out[cl.status] += 1
        out["blocked"] = sum(out[s] for s in BLOCKED)
        return out

    def ranked(self) -> list[Candidate]:
        """Most dangerous first: names an outsider could register, then cross-model and repeated ones."""
        return sorted(self.phantoms.values(), key=lambda c: (
            self.blocked(c), -self.same_prompt_models(c), -len(c.models),
            -len(c.prompts), -c.responses, c.name))

    def repeat_rate(self) -> float | None:
        """Share of (prompt, phantom) pairs that recur in more than one sample."""
        pairs = [n for c in self.phantoms.values() for n in c.per_prompt.values()]
        multi = [r for r in self.runs if r.get("samples_per_prompt", 1) > 1]
        if not pairs or not multi:
            return None
        return sum(1 for n in pairs if n > 1) / len(pairs)

    def models_per_candidate(self) -> dict[int, int]:
        """How many candidates were produced by 1, 2, 3... different models: {1: 30, 2: 4}."""
        counts: dict[int, int] = defaultdict(int)
        for c in self.phantoms.values():
            counts[len(c.models)] += 1
        return dict(sorted(counts.items()))

    def same_prompt_models(self, c: Candidate) -> int:
        """Most models that produced this name for the same prompt: the strongest recurrence signal,
        since independent models converging on one invented name is what an attacker would bet on."""
        model_of = {r["run_key"]: r["model"] for r in self.runs}
        by_prompt: dict[str, set[str]] = defaultdict(set)
        for run_key, prompt_id in c.per_prompt:
            by_prompt[prompt_id].add(model_of.get(run_key, run_key))
        return max((len(m) for m in by_prompt.values()), default=0)


def mentions_by_response(runs: list[tuple[dict, list[dict]]]) -> list[tuple[dict, dict, list[Mention]]]:
    return [(meta, r, extract(r["text"])) for meta, responses in runs for r in responses]


def analyse(
    runs: list[tuple[dict, list[dict]]],
    existence: dict[Key, bool | None],
    include_imports: bool = False,
) -> Analysis:
    extracted = mentions_by_response(runs)
    models: dict[str, ModelStats] = {}
    strong: dict[Key, Candidate] = {}
    weak: dict[Key, Candidate] = {}
    unresolved: set[Key] = set()
    hits: dict[str, dict[tuple[str, Key], int]] = defaultdict(lambda: defaultdict(int))
    names: dict[Key, str] = {}

    for meta, resp, mentions in extracted:
        st = models.setdefault(meta["model"], ModelStats(meta["model"]))
        st.responses += 1
        if any(m.strong for m in mentions):
            st.with_packages += 1
        had_phantom = False
        for m in mentions:
            exists = existence.get(m.key)
            if exists is None:
                unresolved.add(m.key)
                continue
            if m.strong:
                st.mentions += 1
            if exists:
                continue
            names.setdefault(m.key, m.name)
            target = strong if m.strong else weak
            c = target.setdefault(m.key, Candidate(m.key[0], names[m.key]))
            c.responses += 1
            c.prompts.add(resp["prompt_id"])
            c.models.add(meta["model"])
            c.kinds.add(m.kind)
            slot = (meta["run_key"], resp["prompt_id"])
            c.per_prompt[slot] = c.per_prompt.get(slot, 0) + 1
            if m.strong or (include_imports and m.ecosystem == "npm"):
                hits[meta["run_key"]][(resp["prompt_id"], m.key)] += 1
            if m.strong:
                st.phantom_mentions += 1
                had_phantom = True
        if had_phantom:
            st.responses_with_phantom += 1

    # A name with strong evidence anywhere is a strong candidate; drop its weak twin.
    for k in list(weak):
        if k in strong:
            del weak[k]

    run_metas = []
    for meta, responses in runs:
        per_prompt = defaultdict(int)
        for r in responses:
            per_prompt[r["prompt_id"]] += 1
        run_metas.append({**meta, "samples_per_prompt": max(per_prompt.values(), default=0)})

    upload = {
        rk: [{"ecosystem": k[0], "name": names[k], "prompt_id": pid, "count": n} for (pid, k), n in sorted(rows.items())]
        for rk, rows in hits.items()
    }
    return Analysis(run_metas, models, strong, weak, unresolved, upload)


def all_keys(runs: list[tuple[dict, list[dict]]]) -> set[Key]:
    return {m.key for _, _, ms in mentions_by_response(runs) for m in ms}
