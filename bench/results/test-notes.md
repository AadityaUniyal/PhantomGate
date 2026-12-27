# Test-set notes (27 Dec 2026)

The single held-out run, with `static-v2` frozen at commit `8a15b04` and an unchanged working
tree. Full numbers: [test-static-v2-summary.md](test-static-v2-summary.md). The test set holds
891 known-malicious releases discovered after 1 July 2025, with no name that also appears in the
dev set. 0 errors.

## Headline

| | Test (held out) | Dev (used for tuning) |
|---|---|---|
| Recall, `block` | **25.4%** (22.6–28.3) | 27.4% (24.8–30.3) |
| Recall, `caution` or `block` | **67.0%** (63.8–70.0) | 69.2% (66.3–72.0) |
| Hook-only baseline | 64.1% (60.9–67.2) | 65.7% (62.8–68.6) |
| No signal at all | 270 (30%) | 304 (30%) |

Overall, the dev figures held up on unseen, later malware: the intervals overlap, and nothing
suggests the v2 changes were fitted to the dev set. Measured against the success criteria in the
[protocol](../README.md) (recall@caution ≥ 80%, recall@block ≥ 50%), **both are missed**.
FPR@block ≤ 1% is met on the benign set, with the caveat in Deviation 6.

## By ecosystem

| | block | caution or block | hook-only |
|---|---|---|---|
| npm, malicious intent (500) | 26.6% | 64.0% | 62.4% |
| npm, compromised libraries (250) | 28.0% | 78.8% | 75.6% |
| PyPI, malicious intent (125) | 16.0% | 56.8% | 50.4% |
| PyPI, compromised libraries (16) | 18.8% | 56.2% | 43.8% |

- **npm behaves like dev.** Compromised libraries (hijacked releases of real packages, 250 here
  against 23 in dev) do slightly better than malicious-intent packages, because most add an
  install script.
- **PyPI drops sharply: block 16.3% against 30.5% on dev, and `caution` 56.7% against 89.6%.**
  The cause is how the packages ship. 95% of dev PyPI samples are source distributions, where
  pip runs `setup.py` at install. On test, 76 of 141 (54%) are wheels, which run nothing at
  install: the code runs on import. That's the gap the dev notes identified, and on later
  malware it's bigger. With PyPI's measured share of 0.2% malware among new releases, this
  matters less for volume than npm, but the trend runs the wrong way.

## Where `block` comes from

Of 226 test blocks, 166 come from a decisive pattern in install-time code (the v1 rule), and 60
only from a strong match elsewhere (the v2 rule: 55 with an exfiltration endpoint, 6 with decode-and-run,
one has both). The new rule adds about a third on top of v1's blocks, on data it was
never tuned on.

## What this means

1. **`block` is precise and catches about a quarter of malware.** That's the honest headline
   number for this analyzer.
2. **`caution` adds only about 3 points over "it has an install hook".** On its own, the scoring
   doesn't beat the trivial rule there.
3. **The next gain is import-time behaviour, not more weights.** 30% of samples raise no signal,
   and on PyPI the share of wheels is growing. Reaching them needs a signal about what top-level
   code does when imported (network, process spawning, file writes outside the package), still
   without running it.
4. **The test set is now spent for `static-v2`.** Any later engine needs a newer held-out set
   (malware discovered after the dataset commit used here) before its recall can be quoted as
   unbiased.
