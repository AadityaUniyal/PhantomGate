# Benchmark results

How well the static analyzer catches real malicious packages, and how often it flags legitimate
new ones. The method is in [README.md](README.md). Per-sample results and full tables are in
[results/](results). They hold verdicts and signal names only, no package code.

## Held-out test set (run once)

891 known-malicious npm and PyPI releases from Datadog's public dataset, discovered after
1 July 2025, with no name shared with the development set. This set was run a single time, with
the rules frozen at commit `8a15b04` ([summary](results/test-summary.md)).

| | Blocked | Flagged (`caution` or `block`) | "Has an install hook" rule |
|---|---|---|---|
| All (891) | **25.4%** (22.6–28.3) | **67.0%** (63.8–70.0) | 64.1% |
| npm (750) | 27.1% | 68.9% | 66.8% |
| PyPI (141) | 16.3% | 56.7% | 49.6% |

Both targets set in advance (50% blocked, 80% flagged) were missed. PyPI did worst: 54% of these
later PyPI samples ship a wheel, so nothing runs at install and the code runs on import instead.

## Current rules (`static-2026.12.27`)

Changed after the held-out run, using the development and benign sets only.

| | Development set (1,024 malicious) | Benign set (988 new releases) |
|---|---|---|
| Blocked | **37.2%** (34.3–40.2) | **1** (0.1%, upper bound 0.6%) |
| Flagged | **88.2%** (86.1–90.0) | 1.5% (0.9–2.5) |
| Without the 195 registry-spam samples | 46.0% blocked, 85.4% flagged | – |

- **Benign set:** packages first published 1–28 September 2026, 500 per registry, plus 40 popular
  hard cases. A relabel check found 2.8% of the new npm packages in that window to be known malware.
  The one blocked release bundles an offensive-security toolkit. None of the 40 popular packages
  is blocked; 8 are flagged for real install-time behaviour (native builds, binary downloads).
- **What changed:** an install hook alone now reaches `caution`. Exfiltration hosts and
  decode-and-run count wherever they appear. Install-time code that uses the network or a shell
  *and* reads the machine's identity is decisive. Packages whose own code runs `npm publish` are
  flagged as registry spam.
- **Development and benign figures are optimistic.** The rules were tuned on them, so they need a
  new held-out set (malware discovered after 27 Dec 2026) before they can be quoted as results.

## What the misses are

- **Registry spam:** 193 of the npm samples the earlier rules missed republish themselves
  (`npm publish` in their own code). They don't attack the installer; they are now flagged, never
  blocked.
- **Code that runs on import or when a function is called:** most of the 110 samples that still
  raise no signal, especially small PyPI wheels. Network or shell calls in import-time code don't
  separate malware from legitimate packages (17.8% against 12.9% on npm), so they aren't used as
  a signal.

## Limits

- One public dataset. Datadog found many of its samples with its own scanner, so they may be
  easier to catch than malware nobody has reported.
- Static patterns only: nothing is installed or run.

## Next

1. A new held-out set from malware discovered after 27 Dec 2026, run once with the current rules.
2. A fresh benign window for an unbiased false-positive rate.
3. Comparison with GuardDog.
