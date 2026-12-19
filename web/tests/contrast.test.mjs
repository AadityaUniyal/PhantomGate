// WCAG contrast of the design tokens (docs/DESIGN.md §13.2): every text colour must reach
// 4.5:1 on the page background and on both surfaces, in both themes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function block(selector) {
  const start = css.indexOf(selector);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ["text", "text-muted", "text-subtle", "accent", "safe", "caution", "block", "phantom", "unknown"];
const GROUNDS = ["bg", "surface-1", "surface-2"];

for (const [theme, selector] of [["dark", '[data-theme="dark"]'], ["light", '[data-theme="light"]']]) {
  test(`${theme} theme text colours reach 4.5:1`, () => {
    const t = block(selector);
    for (const fg of TEXT) {
      for (const bg of GROUNDS) {
        assert.ok(t[fg] && t[bg], `${theme}: missing --${fg} or --${bg}`);
        const ratio = contrast(t[fg], t[bg]);
        assert.ok(ratio >= 4.5, `${theme}: --${fg} on --${bg} is ${ratio.toFixed(2)}:1`);
      }
    }
  });
}
