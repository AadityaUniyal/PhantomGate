// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_PACKAGES, parseInput } from "../lib/manifest.ts";

const names = (p) => p.packages.map((r) => `${r.ecosystem}:${r.name}`);

test("requirements.txt: versions, extras, markers and comments are stripped", () => {
  const p = parseInput(
    ["# web", "requests[socks]>=2.31 ; python_version > '3.8'", "Flask==3.0.0  # pinned", "", "numpy"].join("\n"),
    "pypi",
  );
  assert.deepEqual(names(p), ["pypi:requests", "pypi:Flask", "pypi:numpy"]);
  assert.deepEqual(p.packages.map((r) => r.line), [2, 3, 5]);
});

test("requirements.txt: options, paths and URLs are skipped with a reason", () => {
  const p = parseInput(["-r base.txt", "-e .", "./local-pkg", "pkg @ https://example.com/pkg.whl", "attrs"].join("\n"), "pypi");
  assert.deepEqual(names(p), ["pypi:attrs"]);
  assert.equal(p.skipped.length, 4);
});

test("package.json: all dependency groups, aliases checked under the real name", () => {
  const json = JSON.stringify(
    {
      name: "app",
      dependencies: { react: "^19.0.0", "@types/node": "^22", alias: "npm:lodash@^4" },
      devDependencies: { typescript: "^5", local: "file:../local", gh: "user/repo" },
    },
    null,
    2,
  );
  const p = parseInput(json, "pypi");
  assert.equal(p.format, "package.json");
  assert.deepEqual(names(p), ["npm:react", "npm:@types/node", "npm:lodash", "npm:typescript"]);
  assert.equal(p.skipped.length, 2);
  assert.ok(p.packages.every((r) => r.line > 1));
});

test("install commands copied from an AI answer", () => {
  const p = parseInput(
    ["pip install -U fastapi uvicorn[standard]", "npm i -D @types/node@20 chalk@5", "python -m pip install httpx"].join("\n"),
    "npm",
  );
  assert.deepEqual(names(p), ["pypi:fastapi", "pypi:uvicorn", "npm:@types/node", "npm:chalk", "pypi:httpx"]);
});

test("explicit pypi:/npm: references, duplicates removed after normalisation", () => {
  const p = parseInput("pypi:Django npm:left-pad\npypi:django\npypi:typing_extensions pypi:typing-extensions", "npm");
  assert.deepEqual(names(p), ["pypi:Django", "npm:left-pad", "pypi:typing_extensions"]);
});

test("invalid names and broken JSON are reported, not guessed", () => {
  assert.equal(parseInput("npm:<script>", "npm").skipped.length, 1);
  const bad = parseInput("{ not json", "npm");
  assert.equal(bad.packages.length, 0);
  assert.equal(bad.skipped[0].reason, "Not valid JSON");
});

test("at most MAX_PACKAGES are sent; the rest are counted", () => {
  const text = Array.from({ length: MAX_PACKAGES + 7 }, (_, i) => `pkg${i}`).join("\n");
  const p = parseInput(text, "pypi");
  assert.equal(p.packages.length, MAX_PACKAGES);
  assert.equal(p.truncated, 7);
});
