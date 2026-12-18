import contextlib
import io
import json
import os
import tempfile
import unittest
from unittest import mock

from phantomgate_watcher import watch
from phantomgate_watcher.registry import Registry, normalize, npm_meta, pypi_meta
from phantomgate_watcher.store import StoreError


def fake_fetch(routes, calls=None):
    """routes: url -> status, (status, body) or a list of those consumed in order."""
    def fetch(url, accept):
        if calls is not None:
            calls.append(url)
        r = routes.get(url, 404)
        if isinstance(r, list):
            r = r.pop(0) if len(r) > 1 else r[0]
        if isinstance(r, Exception):
            raise r
        status, body = (r, None) if isinstance(r, int) else r
        return status, (json.dumps(body).encode() if isinstance(body, dict) else body)
    return fetch


NPM_DOC = {"name": "zz-taken", "dist-tags": {"latest": "1.0.0"}, "time": {"created": "2026-12-18T08:00:00.000Z"},
           "maintainers": [{"name": "someone"}], "repository": {"url": "git+https://example.invalid/x.git"}}
PYPI_DOC = {"info": {"name": "ZZ_Taken", "version": "0.1", "project_urls": {"Source": "https://example.invalid/y"}},
            "releases": {"0.1": [{"upload_time_iso_8601": "2026-12-18T07:00:00Z"}],
                         "0.0": [{"upload_time_iso_8601": "2026-12-17T07:00:00Z"}]}}

ROUTES = {
    "https://registry.npmjs.org/zz-taken": (200, NPM_DOC),
    "https://registry.npmjs.org/@zz%2Fscoped-taken": (200, {"name": "@zz/scoped-taken"}),
    "https://registry.npmjs.org/zz-flaky": 503,
    "https://pypi.org/simple/zz-taken/": (200, b"{}"),
    "https://pypi.org/pypi/zz-taken/json": (200, PYPI_DOC),
    "https://pypi.org/simple/zz-empty/": (200, b"{}"),  # project exists, no files yet
}


class RegistryTests(unittest.TestCase):
    def reg(self, routes=None, calls=None):
        return Registry(fake_fetch(dict(routes or ROUTES), calls), sleep=lambda s: None)

    def test_observations(self):
        r = self.reg()
        self.assertFalse(r.observe("npm", "zz-ghost").exists)
        self.assertFalse(r.observe("pypi", "zz-ghost").exists)
        self.assertIsNone(r.observe("npm", "zz-flaky"))  # unknown, not "missing"
        npm = r.observe("npm", "ZZ-Taken")
        self.assertTrue(npm.exists)
        self.assertEqual(npm.meta, {"name": "zz-taken", "latest_version": "1.0.0", "maintainer_count": 1,
                                    "registry_created_at": "2026-12-18T08:00:00.000Z",
                                    "repository_url": "git+https://example.invalid/x.git"})
        py = r.observe("pypi", "zz.taken")
        self.assertEqual(py.meta["registry_created_at"], "2026-12-17T07:00:00Z")  # earliest upload
        self.assertEqual((py.meta["name"], py.meta["latest_version"]), ("ZZ_Taken", "0.1"))
        self.assertTrue(r.observe("npm", "@zz/scoped-taken").exists)
        empty = r.observe("pypi", "zz_empty")
        self.assertTrue(empty.exists)  # a project with no releases still holds the name
        self.assertEqual(empty.meta, {"name": "zz_empty"})

    def test_retries_then_succeeds(self):
        calls = []
        r = self.reg({"https://registry.npmjs.org/zz-slow": [429, OSError("reset"), 404]}, calls)
        self.assertFalse(r.observe("npm", "zz-slow").exists)
        self.assertEqual(len(calls), 3)

    def test_normalize_and_meta_edge_cases(self):
        self.assertEqual(normalize("pypi", "Zz_A.b"), "zz-a-b")
        self.assertEqual(normalize("npm", "@Zz/A"), "@zz/a")
        self.assertEqual(npm_meta({"repository": "github:a/b", "maintainers": "odd"}), {"repository_url": "github:a/b"})
        self.assertEqual(pypi_meta({}), {})


class WatchTests(unittest.TestCase):
    NAMES = [{"ecosystem": "npm", "name": "zz-ghost"}, {"ecosystem": "npm", "name": "zz-taken"},
             {"ecosystem": "pypi", "name": "zz-secret-ghost"}, {"ecosystem": "npm", "name": "zz-flaky"}]

    def test_check_splits_names(self):
        res = watch.check(self.NAMES, Registry(fake_fetch(dict(ROUTES)), sleep=lambda s: None))
        self.assertEqual([c["name"] for c in res["checked"]], ["zz-ghost", "zz-secret-ghost"])
        self.assertEqual([r["name"] for r in res["registered"]], ["zz-taken"])
        self.assertEqual(res["registered"][0]["latest_version"], "1.0.0")
        self.assertEqual(res["errors"], 1)

    def run_main(self, store, env=None):
        out = io.StringIO()
        env = {"GITHUB_ACTIONS": "true", **(env or {})}
        with mock.patch.dict(os.environ, env, clear=False), \
                mock.patch.object(watch.Supabase, "from_env", return_value=store), \
                mock.patch.object(watch, "Registry", lambda: Registry(fake_fetch(dict(ROUTES)), sleep=lambda s: None)), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = watch.main([])
        return code, out.getvalue()

    def test_main_records_and_never_prints_unregistered_names(self):
        store = mock.Mock()
        store.watchlist.return_value = self.NAMES
        store.record.return_value = {"checked": 2, "registered": [{"name": "zz-taken"}]}
        with tempfile.TemporaryDirectory() as d:
            summary = os.path.join(d, "summary.md")
            code, out = self.run_main(store, {"GITHUB_STEP_SUMMARY": summary})
            with open(summary, encoding="utf-8") as f:
                out += f.read()
        self.assertEqual(code, 0)
        payload = store.record.call_args[0][0]
        self.assertEqual((len(payload["checked"]), len(payload["registered"]), payload["errors"]), (2, 1, 1))
        self.assertIn("started_at", payload)
        self.assertIn("REGISTERED npm:zz-taken", out)
        self.assertIn("::warning title=Phantom name registered::npm:zz-taken", out)
        for secret in ("zz-ghost", "zz-secret-ghost", "zz-flaky"):
            self.assertNotIn(secret, out)  # public CI logs must not list unregistered names

    def test_store_failure_is_an_error_without_names(self):
        store = mock.Mock()
        store.watchlist.side_effect = StoreError("Supabase GET phantom_watchlist: HTTP 401")
        code, out = self.run_main(store)
        self.assertEqual(code, 1)
        self.assertIn("HTTP 401", out)

    def test_missing_secrets_skip_in_ci(self):
        code, out = self.run_main(None)
        self.assertEqual(code, 0)
        self.assertIn("not set", out)

    def test_watchlist_file_is_dry_run(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "w.json")
            with open(p, "w", encoding="utf-8") as f:
                json.dump(self.NAMES, f)
            store = mock.Mock()
            with mock.patch.object(watch, "Registry", lambda: Registry(fake_fetch(dict(ROUTES)), sleep=lambda s: None)), \
                    mock.patch.object(watch.Supabase, "from_env", return_value=store), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(watch.main(["--watchlist-file", p]), 0)
            store.record.assert_not_called()
            store.watchlist.assert_not_called()


if __name__ == "__main__":
    unittest.main()
