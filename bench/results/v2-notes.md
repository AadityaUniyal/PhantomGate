# static-v2 notes (27 Dec 2026)

`static-v2` is the revision proposed in the [benign notes](benign-notes.md), frozen on
27 Dec 2026 before any test-set run. Full numbers:
[dev](dev-static-v2-summary.md) and [benign](benign-static-v2-summary.md). The v1 runs are
kept next to them for comparison.

## What changed

1. An install hook alone scores 30 (was 15), so it reaches `caution`.
2. An exfiltration endpoint or decode-and-run outside install-time code is a **strong** match,
   which can reach `block`, with two exceptions found on the benign set: the Telegram bot API
   (four legitimate bot libraries) and test files.
3. Credential paths, environment dumps and bare-IP URLs outside install-time code now score 0
   (were 5–10). They stay decisive inside install-time code.

## Results

| | static-v1 | static-v2 | hook-only |
|---|---|---|---|
| Dev recall, `block` (1,024 malicious) | 15.4% (13.3–17.8) | **27.4%** (24.8–30.3) | – |
| Dev recall, `caution` or `block` | 37.0% (34.1–40.0) | **69.2%** (66.3–72.0) | 65.7% (62.8–68.6) |
| Benign FPR, `block` (new releases) | 0 / 989 | 1 / 985 (0.1%, upper bound 0.6%) | – |
| Benign FPR, `caution` or `block` | 0.9% | 1.4% (0.8–2.4) | 1.3% (0.8–2.2) |
| Hard cases, `caution` or `block` (40 popular packages) | 4 | 8 | 8 |

Per sample on dev, no verdict went down. 123 samples moved up to `block`: 102 through a strong
exfiltration endpoint and 21 through decode-and-run. Most of the 298 that moved from `safe` to
`caution` did so through the install hook alone.

**The one benign block** is `devin-agi` 4.0.0 on PyPI. It bundles a Burp Collaborator endpoint
and a decode-and-run template. It reads as an offensive-security toolkit rather than malware,
but no user installing a "Devin" package expects that, so a block is defensible. It's counted as a
false positive here because the set's label says benign.

## What this does and doesn't show

- **`block` got better without losing precision.** Recall nearly doubled, and at npm's measured
  malware rate a `block` is still right at least 43% of the time (cautious bound).
- **`caution` is still no better than the trivial rule.** v2's `caution` is now mostly the
  install-hook rule: 69.2% against 65.7% recall, at about the same false-positive rate. The extra
  3.5 points come from import-time exfiltration and decode-and-run. Install hooks are
  common in legitimate packages with native builds: bcrypt, sqlite3, puppeteer and core-js now
  reach `caution`.
- **The benign rate for v2 is optimistic.** The two exceptions in change 2 were chosen after
  seeing what v2 would block on this same set (Deviation 6 in the [protocol](../README.md)). A
  fresh window drawn after the freeze is needed for an unbiased rate.
- **The 304 dev samples with no signal at all are untouched.** Most are npm packages whose code
  runs on import and contacts hosts that aren't on any list. Reaching them needs a different
  kind of signal (for example, what the code does on import), not a reweighting.

## Next

1. ~~Run the held-out test set once with the frozen `static-v2`.~~ Done: see the [test notes](test-notes.md).
2. Draw a second benign window (after 27 Dec 2026) for an unbiased false-positive rate.
3. GuardDog comparison (needs Docker).
