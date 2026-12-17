import os
import tempfile
import unittest

from phantomgate_harvester.claims import (
    OPEN, SCOPE_HELD, SIMILAR, STDLIB, UNKNOWN, Claim, PyPIIndex, assess, is_pypi_stdlib,
    separator_free, ultranormalize,
)
from phantomgate_harvester.cli import _assess_claims
from phantomgate_harvester.registry import ExistenceChecker
from phantomgate_harvester.report import all_keys, analyse
from phantomgate_harvester.upload import payload

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


class Rules(unittest.TestCase):
    def test_stdlib_names(self):
        for name in ("json", "os.path", "OS_Path", "urllib2", "ConfigParser", "email.mime.text"):
            self.assertTrue(is_pypi_stdlib(name), name)
        for name in ("requests", "numpy", "zz-ghost-lib"):
            self.assertFalse(is_pypi_stdlib(name), name)

    def test_stdlib_list_matches_cli_copy(self):
        def read(*parts):
            with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
                return f.read()
        self.assertEqual(read("harvester", "src", "phantomgate_harvester", "pypi_stdlib.txt"),
                         read("cli", "internal", "registry", "pypi_stdlib.txt"))

    def test_ultranormalize_matches_warehouse(self):
        # drop . _ -, l/L/i/I -> 1, o/O -> 0, lower-case
        self.assertEqual(ultranormalize("Fl_ask-L0g.io"), "f1ask10g10")
        self.assertEqual(ultranormalize("pyg1m"), ultranormalize("py-gim"))

    def test_separator_free(self):
        self.assertEqual(separator_free("npm", "ch-alk"), "chalk")
        self.assertEqual(separator_free("pypi", "Foo_Bar.x"), "foobarx")
        self.assertIsNone(separator_free("npm", "chalk"))
        self.assertIsNone(separator_free("pypi", "FooBar"))
        self.assertIsNone(separator_free("npm", "@acme/wid-get"))  # scope rules, not spelling


class Assess(unittest.TestCase):
    def test_statuses(self):
        found = {("npm", "chalk"): True, ("npm", "zzghost"): False, ("pypi", "zzflaky"): None}
        cases = [
            (("npm", "@big/x"), "@big/x", True, Claim(SCOPE_HELD)),
            (("npm", "@none/x"), "@none/x", False, Claim(OPEN)),
            (("npm", "@slow/x"), "@slow/x", None, Claim(UNKNOWN)),
            (("pypi", "os-path"), "os.path", None, Claim(STDLIB)),
            (("npm", "ch-alk"), "ch-alk", None, Claim(SIMILAR, "chalk")),
            (("npm", "zz-ghost"), "zz-ghost", None, Claim(OPEN)),
            (("pypi", "zz-flaky"), "zz-flaky", None, Claim(UNKNOWN)),
            (("npm", "zzplain"), "zzplain", None, Claim(OPEN)),
        ]
        for key, name, owned, want in cases:
            self.assertEqual(assess(key, name, owned, found), want, name)
        self.assertTrue(Claim(SIMILAR).blocked and not Claim(OPEN).blocked and not Claim(UNKNOWN).blocked)

    def test_full_index_beats_probe(self):
        index = PyPIIndex(["Flask-Login", "zz-ghost-lib"], fetched_at=0)
        # o/0 and l/1 folding only the full index can see
        self.assertEqual(assess(("pypi", "f1ask-10gin"), "f1ask-10gin", None, {}, index), Claim(SIMILAR, "Flask-Login"))
        self.assertEqual(assess(("pypi", "zz-other"), "zz-other", None, {}, index), Claim(OPEN))
        # a name is never "similar" to itself (it may have been registered since the existence check)
        self.assertIsNone(index.similar("ZZ_Ghost.Lib"))
        self.assertEqual(assess(("pypi", "json"), "json", None, {}, index), Claim(STDLIB))

    def test_index_cache(self):
        fetches = []
        clock = [1000.0]

        def fetch():
            fetches.append(1)
            return ["Alpha-One"]

        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "idx.json.gz")
            PyPIIndex.load(path, fetch, now=lambda: clock[0])
            idx = PyPIIndex.load(path, fetch, now=lambda: clock[0])
            self.assertEqual((len(fetches), idx.similar("alphaone")), (1, "Alpha-One"))
            clock[0] += 86400
            PyPIIndex.load(path, fetch, now=lambda: clock[0])
            self.assertEqual(len(fetches), 2)


class Pipeline(unittest.TestCase):
    def test_claims_rank_summary_and_upload(self):
        text = ("```bash\npip install json zz-ghost-lib zz_split.name\n"
                "npm install ch-alk zz-npm-ghost @bigco/zz-ghost\n```")
        meta = {"run_key": "k", "model": "m", "prompt_set": "s"}
        runs = [(meta, [{"prompt_id": "p1", "sample": 0, "text": text}])]
        a = analyse(runs, {k: False for k in all_keys(runs)})
        a.scopes = {"bigco": True}
        live = {"https://registry.npmjs.org/chalk": 200, "https://pypi.org/simple/zzsplitname/": 503}
        checker = ExistenceChecker(None, status=lambda url: live.get(url, 404), backoff=0)
        _assess_claims(a, checker, "", pypi_index=False)

        status = {k[1]: cl.status for k, cl in a.claims.items()}
        self.assertEqual(status, {
            "json": STDLIB, "zz-ghost-lib": OPEN, "zz-split-name": UNKNOWN,
            "ch-alk": SIMILAR, "zz-npm-ghost": OPEN, "@bigco/zz-ghost": SCOPE_HELD,
        })
        self.assertEqual(a.claims[("npm", "ch-alk")].similar_to, "chalk")
        s = a.claim_summary()
        self.assertEqual((s["open"], s["blocked"], s["unknown"]), (2, 3, 1))
        self.assertEqual({c.name for c in a.ranked()[-3:]}, {"json", "ch-alk", "@bigco/zz-ghost"})
        self.assertEqual(a.pypi_similarity, "separator probe")

        p = payload(meta, a.hits["k"], False, a.claims)
        self.assertEqual(len(p["claims"]), 6)
        self.assertIn({"ecosystem": "pypi", "name": "json", "status": STDLIB}, p["claims"])
        self.assertEqual(payload(meta, a.hits["k"], False)["claims"], [])


if __name__ == "__main__":
    unittest.main()
