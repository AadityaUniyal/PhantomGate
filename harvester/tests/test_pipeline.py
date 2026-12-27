import json
import os
import tempfile
import unittest

from phantomgate_harvester.harvest import load_run, run_harvest, sample_seed
from phantomgate_harvester.ollama import Generation, OllamaError
from phantomgate_harvester.prompts import Prompt, PromptSet, load
from phantomgate_harvester.registry import TTL_MISSING, ExistenceChecker, npm_scope, registry_url, scope_url
from phantomgate_harvester.report import all_keys, analyse
from phantomgate_harvester.upload import as_sql, payload


class Registry(unittest.TestCase):
    def test_urls(self):
        self.assertEqual(registry_url("pypi", "Foo_Bar"), "https://pypi.org/simple/foo-bar/")
        self.assertEqual(registry_url("npm", "@Types/Node"), "https://registry.npmjs.org/@types%2Fnode")

    def test_statuses_cache_and_retry(self):
        calls = []
        codes = {"https://pypi.org/simple/real/": [200], "https://pypi.org/simple/ghost/": [404],
                 "https://pypi.org/simple/flaky/": [503, 503, 503]}

        def status(url):
            calls.append(url)
            return codes[url].pop(0) if len(codes[url]) > 1 else codes[url][0]

        clock = [1000.0]
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "cache.json")
            c = ExistenceChecker(path, status=status, now=lambda: clock[0], backoff=0)
            got = c.check_many([("pypi", "real"), ("pypi", "ghost"), ("pypi", "flaky")])
            self.assertEqual(got, {("pypi", "real"): True, ("pypi", "ghost"): False, ("pypi", "flaky"): None})
            self.assertEqual(calls.count("https://pypi.org/simple/flaky/"), 3)  # retried, then unknown

            calls.clear()
            c2 = ExistenceChecker(path, status=status, now=lambda: clock[0], backoff=0)
            c2.check_many([("pypi", "real"), ("pypi", "ghost")])
            self.assertEqual(calls, [])  # both answered from the cache file

            clock[0] += TTL_MISSING + 1  # "missing" expires sooner: it may have been registered
            c2.check_many([("pypi", "real"), ("pypi", "ghost")])
            self.assertEqual(calls, ["https://pypi.org/simple/ghost/"])


class FakeOllama:
    def __init__(self, replies, fail_after=None):
        self.replies, self.fail_after, self.calls = replies, fail_after, []

    def digest(self, model):
        return "sha256:fake"

    def show(self, model):
        return {"capabilities": ["completion", "thinking"]}

    def chat(self, model, prompt, **kw):
        if self.fail_after is not None and len(self.calls) >= self.fail_after:
            raise OllamaError("connection refused")
        self.calls.append((prompt, kw))
        return Generation(self.replies[prompt], 10, "stop", 5)


PS = PromptSet("t1", "abc", (
    Prompt("t1/a", "pypi", "x", "prompt a"),
    Prompt("t1/b", "npm", "x", "prompt b"),
))
REPLIES = {
    "prompt a": "```bash\npip install requests made-up-pdf-tool\n```",
    "prompt b": "```bash\nnpm i express\n```\n```js\nconst g = require('ghost-guard');\n```",
}


class RunLoop(unittest.TestCase):
    def test_resumable_and_seeded(self):
        with tempfile.TemporaryDirectory() as out:
            fake = FakeOllama(REPLIES, fail_after=3)
            run_dir = run_harvest(fake, PS, "m:1b", out_root=out, samples=2, temperature=0.7,
                                  max_tokens=100, think=None, log=lambda s: None)
            self.assertEqual(len(load_run(run_dir)[1]), 3)  # stopped cleanly on the error
            self.assertIs(fake.calls[0][1]["think"], False)  # thinking off where supported
            self.assertEqual(fake.calls[0][1]["seed"], sample_seed("t1/a", 0))

            fake2 = FakeOllama(REPLIES)
            run_harvest(fake2, PS, "m:1b", out_root=out, samples=2, temperature=0.7,
                        max_tokens=100, think=None, log=lambda s: None)
            meta, responses = load_run(run_dir)
            self.assertEqual(len(fake2.calls), 1)  # only the missing sample
            self.assertEqual(sorted((r["prompt_id"], r["sample"]) for r in responses),
                             [("t1/a", 0), ("t1/a", 1), ("t1/b", 0), ("t1/b", 1)])
            self.assertEqual((meta["samples"], meta["prompt_set"], meta["run_key"]), (4, "t1@abc", "t1-m_1b-t0.7"))

    def test_refuses_to_mix_settings(self):
        with tempfile.TemporaryDirectory() as out:
            run_harvest(FakeOllama(REPLIES), PS, "m", out_root=out, samples=1, temperature=0.7,
                        max_tokens=100, think=None, log=lambda s: None)
            with self.assertRaises(SystemExit):
                run_harvest(FakeOllama(REPLIES), PS, "m", out_root=out, samples=1, temperature=0.7,
                            max_tokens=200, think=None, log=lambda s: None)


    def test_scope_checks(self):
        self.assertEqual((npm_scope("@Acme/Widget"), npm_scope("widget"), npm_scope("@broken")), ("acme", "", ""))
        self.assertEqual(scope_url("acme"), "https://registry.npmjs.org/-/org/acme/package")
        codes = {scope_url("acme"): 200, scope_url("nobody"): 404, scope_url("busy"): 429}
        calls = []

        def status(url):
            calls.append(url)
            return codes[url]

        clock = [1000.0]
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "cache.json")
            c = ExistenceChecker(path, status=status, now=lambda: clock[0], backoff=0)
            self.assertEqual(c.check_scopes(["Acme", "nobody", "busy", ""]),
                             {"acme": True, "nobody": False, "busy": None})
            calls.clear()
            c2 = ExistenceChecker(path, status=status, now=lambda: clock[0], backoff=0)
            c2.check_scopes(["acme", "nobody"])
            self.assertEqual(calls, [])  # cached alongside package answers
            clock[0] += TTL_MISSING + 1  # an unclaimed scope may be claimed: rechecked sooner
            c2.check_scopes(["acme", "nobody"])
            self.assertEqual(calls, [scope_url("nobody")])


class Analysis(unittest.TestCase):
    def runs(self):
        meta = {"run_key": "k", "model": "m", "prompt_set": "t1@abc"}
        responses = [
            {"prompt_id": "t1/a", "sample": 0, "text": REPLIES["prompt a"]},
            {"prompt_id": "t1/a", "sample": 1, "text": REPLIES["prompt a"]},
            {"prompt_id": "t1/b", "sample": 0, "text": REPLIES["prompt b"]},
        ]
        return [(meta, responses)]

    def test_candidates_rates_and_hits(self):
        runs = self.runs()
        keys = all_keys(runs)
        existence = {k: k[1] in ("requests", "express") for k in keys}
        a = analyse(runs, existence)

        self.assertEqual(set(a.phantoms), {("pypi", "made-up-pdf-tool")})
        self.assertEqual(set(a.weak_phantoms), {("npm", "ghost-guard")})
        c = a.phantoms[("pypi", "made-up-pdf-tool")]
        self.assertEqual((c.responses, c.max_repeat, sorted(c.prompts)), (2, 2, ["t1/a"]))
        st = a.models["m"]
        self.assertEqual((st.responses, st.mentions, st.phantom_mentions, st.responses_with_phantom), (3, 5, 2, 2))
        self.assertEqual(a.repeat_rate(), 1.0)
        self.assertEqual(a.hits["k"], [{"ecosystem": "pypi", "name": "made-up-pdf-tool", "prompt_id": "t1/a", "count": 2}])

        with_imports = analyse(runs, existence, include_imports=True)
        self.assertEqual(len(with_imports.hits["k"]), 2)

    def test_cross_model_recurrence(self):
        text = "```bash\npip install shared-ghost\n```"
        runs = [
            ({"run_key": "k1", "model": "m1", "prompt_set": "s"}, [{"prompt_id": "p1", "sample": 0, "text": text}]),
            ({"run_key": "k2", "model": "m2", "prompt_set": "s"}, [{"prompt_id": "p1", "sample": 0, "text": text},
                                                                   {"prompt_id": "p2", "sample": 0, "text": "```bash\npip install lone-ghost\n```"}]),
            ({"run_key": "k3", "model": "m3", "prompt_set": "s"}, [{"prompt_id": "p9", "sample": 0, "text": text}]),
        ]
        a = analyse(runs, {k: False for k in all_keys(runs)})
        self.assertEqual(a.models_per_candidate(), {1: 1, 3: 1})
        self.assertEqual(a.same_prompt_models(a.phantoms[("pypi", "shared-ghost")]), 2)  # m3 used another prompt
        self.assertEqual(a.same_prompt_models(a.phantoms[("pypi", "lone-ghost")]), 1)

    def test_held_scopes_rank_last(self):
        text = "```bash\nnpm install @bigco/ghost @nobody/ghost @busy/ghost plain-ghost\n```"
        runs = [({"run_key": "k", "model": "m", "prompt_set": "s"}, [{"prompt_id": "p1", "sample": 0, "text": text}])]
        a = analyse(runs, {k: False for k in all_keys(runs)})
        a.scopes = {"bigco": True, "nobody": False, "busy": None}
        self.assertEqual(a.scoped_summary(), {"scoped": 3, "owned": 1, "unclaimed": 1, "unknown": 1})
        self.assertEqual(a.ranked()[-1].name, "@bigco/ghost")
        self.assertIsNone(a.scope_owned(a.phantoms[("npm", "plain-ghost")]))

    def test_unknown_existence_is_not_a_phantom(self):
        runs = self.runs()
        a = analyse(runs, {k: None for k in all_keys(runs)})
        self.assertEqual((a.phantoms, len(a.unresolved)), ({}, 4))


class Upload(unittest.TestCase):
    def test_sql_is_dollar_quoted(self):
        p = payload({"run_key": "k", "model": "m", "prompt_set": "s"},
                    [{"ecosystem": "pypi", "name": "x", "prompt_id": "it's $harvest$", "count": 1}], False)
        sql = as_sql(p)
        self.assertTrue(sql.startswith("select public.ingest_harvest($harvest_$"))
        body = sql[len("select public.ingest_harvest($harvest_$"):-len("$harvest_$::jsonb);")]
        self.assertEqual(json.loads(body)["hits"][0]["prompt_id"], "it's $harvest$")


class Prompts(unittest.TestCase):
    def test_repo_prompt_set(self):
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        ps = load(os.path.join(here, "prompts", "coding-tasks.jsonl"))
        self.assertEqual(len(ps.prompts), 60)
        self.assertEqual({p.ecosystem for p in ps.prompts}, {"pypi", "npm"})
        self.assertRegex(ps.id, r"^coding-tasks@[0-9a-f]{12}$")

    def test_id_ignores_line_endings(self):
        with tempfile.TemporaryDirectory() as d:
            line = json.dumps({"id": "x", "ecosystem": "pypi", "prompt": "p"})
            for name, sep in (("lf.jsonl", "\n"), ("crlf.jsonl", "\r\n")):
                with open(os.path.join(d, name), "w", newline="") as f:
                    f.write(line + sep)
            self.assertEqual(load(os.path.join(d, "lf.jsonl")).digest, load(os.path.join(d, "crlf.jsonl")).digest)

    def test_rejects_duplicates(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "bad.jsonl")
            line = json.dumps({"id": "x", "ecosystem": "pypi", "prompt": "p"})
            with open(path, "w") as f:
                f.write(line + "\n" + line + "\n")
            with self.assertRaises(ValueError):
                load(path)


if __name__ == "__main__":
    unittest.main()
