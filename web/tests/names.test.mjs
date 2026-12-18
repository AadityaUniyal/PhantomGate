// Run with: npm test (Node strips the TypeScript types from lib/names.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, parseRef, isValidName, packagePath } from "../lib/names.ts";

test("PEP 503 normalisation for PyPI, lowercase for npm", () => {
  assert.equal(normalize("pypi", "Foo__Bar.baz"), "foo-bar-baz");
  assert.equal(normalize("npm", "@Types/Node"), "@types/node");
});

test("parseRef accepts names with versions and scopes", () => {
  assert.deepEqual(parseRef("pypi:requests==2.32.3"), { ecosystem: "pypi", name: "requests" });
  assert.deepEqual(parseRef("NPM: @types/node@20"), { ecosystem: "npm", name: "@types/node" });
  assert.deepEqual(parseRef("npm chalk@5"), { ecosystem: "npm", name: "chalk" });
});

test("parseRef rejects missing ecosystems and invalid names", () => {
  assert.ok("error" in parseRef("requests"));
  assert.ok("error" in parseRef("pypi:../etc/passwd"));
  assert.ok("error" in parseRef("npm:<script>"));
  assert.equal(isValidName("pypi", "-bad"), false);
  assert.equal(isValidName("npm", "@scope/ok-name"), true);
});

test("scoped npm paths keep the slash between scope and name", () => {
  assert.equal(packagePath("npm", "@types/node"), "/p/npm/%40types/node");
});
