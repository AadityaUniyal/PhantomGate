"""Tests for the benchmark helpers. Synthetic data only: no dataset sample is read."""

import io
import json
import os
import sys
import http.client
import unittest
import zipfile
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import compare  # noqa: E402
import guarddog  # noqa: E402
import make_benign  # noqa: E402
import report  # noqa: E402
import run  # noqa: E402


def zip_of(files: dict[str, str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for path, body in files.items():
            zf.writestr(path, body)
    return buf.getvalue()


class Intervals(unittest.TestCase):
    def test_zero_of_forty_matches_the_published_bound(self):
        lo, hi = report.wilson(0, 40)
        self.assertEqual(lo, 0.0)
        self.assertAlmostEqual(hi, 0.0876, places=3)  # the "8.8%" quoted for the 40 popular packages

    def test_bounds_stay_inside_zero_and_one(self):
        for k, n in ((0, 1), (1, 1), (5, 10), (891, 891)):
            lo, hi = report.wilson(k, n)
            self.assertTrue(0.0 <= lo <= k / n <= hi <= 1.0, (k, n, lo, hi))

    def test_empty_group(self):
        self.assertEqual(report.wilson(0, 0), (0.0, 0.0))
        self.assertEqual(report.pct(0, 0), "–")

    def test_pct_format(self):
        self.assertEqual(report.pct(226, 891), "25.4% (22.6–28.3)")


class SampleLayout(unittest.TestCase):
    def test_npm_scope_written_with_two_at_signs(self):
        self.assertEqual(run.registry_name("npm", "@scope@name"), "@scope/name")
        self.assertEqual(run.registry_name("npm", "plain"), "plain")
        self.assertEqual(run.registry_name("pypi", "a@b"), "a@b")

    def test_shallowest_path(self):
        self.assertEqual(run.shallowest(["a/b/c/", "a/b/", "z/"]), "z/")
        self.assertIsNone(run.shallowest([]))

    def test_npm_root_and_registry_scripts(self):
        info = {"versions": {"1.0.0": {"scripts": {"postinstall": "node x.js"}}}}
        data = zip_of({"tmp/r4nd/zz/package/package.json": "{}", "tmp/r4nd/zz/package/x.js": "",
                       "tmp/r4nd/zz/package_info-zz.json": json.dumps(info)})
        facts = run.prepare({"ecosystem": "npm", "version": "1.0.0"}, data)
        self.assertEqual(facts["root"], "tmp/r4nd/zz/package/")
        self.assertEqual(facts["install_scripts"], {"postinstall": "node x.js"})
        self.assertEqual((facts["layout"], facts["facts"]), ("npm", "registry"))

    def test_pypi_sdist_and_wheel_facts(self):
        info = {"releases": {"1.0": [{"packagetype": "sdist"}, {"packagetype": "bdist_wheel"}]}}
        data = zip_of({"zz-1.0/setup.py": "", "zz-1.0/PKG-INFO": "", "package_info-zz.json": json.dumps(info)})
        facts = run.prepare({"ecosystem": "pypi", "version": "1.0"}, data)
        self.assertEqual((facts["root"], facts["layout"]), ("zz-1.0/", "sdist"))
        self.assertIs(facts["has_wheel"], True)

    def test_wheel_layout(self):
        data = zip_of({"x/zz/__init__.py": "", "x/zz-1.0.dist-info/WHEEL": ""})
        facts = run.prepare({"ecosystem": "pypi", "version": "1.0"}, data)
        self.assertEqual((facts["root"], facts["layout"], facts["has_wheel"]), ("x/", "wheel", True))



class Retries(unittest.TestCase):
    def test_rpc_call_survives_dropped_responses(self):
        calls = []

        class Flaky:
            def changelog_last_serial(self):
                calls.append(1)
                if len(calls) < 3:
                    raise http.client.IncompleteRead(b"", 10)
                return 42

        with mock.patch.object(make_benign.time, "sleep"):
            self.assertEqual(make_benign.rpc_call(Flaky(), "changelog_last_serial"), 42)
        self.assertEqual(len(calls), 3)

    def test_rpc_call_gives_up(self):
        class Down:
            def changelog_last_serial(self):
                raise OSError("down")

        with mock.patch.object(make_benign.time, "sleep"), self.assertRaises(RuntimeError):
            make_benign.rpc_call(Down(), "changelog_last_serial", tries=2)


class GuardDog(unittest.TestCase):
    def test_worst_label_wins(self):
        self.assertEqual(guarddog.worst(["low", "high_risk", "suspicious"]), "high_risk")
        self.assertEqual(guarddog.worst([]), "no_risks_detected")

    def test_capability_rules_are_not_threats(self):
        results = {"capability-filesystem-read": [{"location": "a.py:1"}], "threat-process-hooks": [{}],
                   "threat-network-exfiltration": {}, "typosquatting": "x"}
        self.assertEqual(guarddog.threat_rules(results), ["threat-process-hooks", "typosquatting"])


class Comparison(unittest.TestCase):
    def test_rates_and_overlap(self):
        ps = [({"level": "block"}, {"gd_label": "low"}),
              ({"level": "caution"}, {"gd_label": "high_risk"}),
              ({"level": "safe"}, {"gd_label": "suspicious"}),
              ({"level": "safe"}, {"gd_label": "no_risks_detected"})]
        self.assertEqual(compare.rates(ps), {"n": 4, "ours_block": 1, "ours_flag": 2, "gd_block": 1, "gd_flag": 2})
        self.assertEqual(compare.overlap(ps), (1, 1, 1, 1))

    def test_key_prefers_blob(self):
        self.assertEqual(compare.key({"blob": "ab", "ecosystem": "npm", "name": "x", "version": "1"}), ("ab",))
        self.assertEqual(compare.key({"blob": None, "ecosystem": "npm", "name": "x", "version": "1"}), ("npm", "x", "1"))

if __name__ == "__main__":
    unittest.main()
