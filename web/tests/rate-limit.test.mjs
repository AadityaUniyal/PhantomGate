// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp, createLimiter, limitHeaders } from "../lib/rate-limit.ts";

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

test("allows up to the limit, then refuses until the window ends", () => {
  const c = clock();
  const l = createLimiter({ limit: 3, windowMs: 60_000, now: c.now });
  assert.deepEqual([1, 2, 3].map(() => l.hit("a").ok), [true, true, true]);
  const refused = l.hit("a");
  assert.equal(refused.ok, false);
  assert.equal(refused.remaining, 0);
  assert.equal(refused.resetMs, 60_000);
  c.advance(59_999);
  assert.equal(l.hit("a").ok, false);
  c.advance(1);
  const fresh = l.hit("a");
  assert.equal(fresh.ok, true);
  assert.equal(fresh.remaining, 2);
});

test("keys are counted separately", () => {
  const l = createLimiter({ limit: 1, windowMs: 1000, now: clock().now });
  assert.equal(l.hit("a").ok, true);
  assert.equal(l.hit("b").ok, true);
  assert.equal(l.hit("a").ok, false);
});

test("memory stays bounded under many distinct keys", () => {
  const c = clock();
  const l = createLimiter({ limit: 5, windowMs: 1000, maxKeys: 100, now: c.now });
  for (let i = 0; i < 1000; i++) l.hit(`ip-${i}`);
  assert.ok(l.size() <= 100);
  c.advance(1000);
  l.hit("late");
  assert.equal(l.size(), 1, "expired windows are pruned");
});

test("client IP comes from the first X-Forwarded-For entry", () => {
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })), "203.0.113.7");
  assert.equal(clientIp(new Headers({ "x-real-ip": "198.51.100.2" })), "198.51.100.2");
  assert.equal(clientIp(new Headers()), "unknown");
});

test("429 headers include Retry-After in whole seconds", () => {
  assert.deepEqual(limitHeaders({ ok: false, limit: 20, remaining: 0, resetMs: 1500 }), {
    "RateLimit-Limit": "20",
    "RateLimit-Remaining": "0",
    "RateLimit-Reset": "2",
    "Retry-After": "2",
  });
  assert.equal("Retry-After" in limitHeaders({ ok: true, limit: 20, remaining: 5, resetMs: 100 }), false);
});
