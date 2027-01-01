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
- **Development and September figures are optimistic.** The rules were tuned on them. The
  October window below gives the unbiased false-positive rate; catch rates still need a new
  held-out set (malware discovered after 27 Dec 2026).

## Unseen benign window (October 2026)

1,000 packages first published 1–28 October 2026 (500 per registry), drawn after the rules were
frozen and never used to tune them, so this is the false-positive rate to quote
([summary](results/benign-oct-summary.md)). 14 could not be fetched.

| | Blocked | Flagged (`caution` or `block`) |
|---|---|---|
| All (986) | **0.2%** (0.1–0.7) | **0.4%** (0.2–1.0) |
| npm (498) | 0 (upper bound 0.8%) | 0 (upper bound 0.8%) |
| PyPI (488) | 0.4% (0.1–1.5) | 0.8% (0.3–2.1) |

- **The two blocked releases are both false positives.** One builds a regular expression with an
  escaped NUL byte, which the decode-and-run pattern mistook for hidden code. The other is a
  security tool for AI agents whose deny-lists and prompt-injection demo name SSH keys and ngrok.
- The relabel check found 1.2% of the drawn new npm packages and 1.0% of the PyPI ones to be
  known malware, kept out of the set.
- The flagged rate is lower than September's 1.5%; the two windows' intervals just overlap.
- **Fixed since:** `static-2026.12.29` no longer reads `re.compile` as decode-and-run, and a host
  named only in a JSON data file no longer blocks on its own. That clears both. All 134
  development samples blocked by these signals stay blocked. The figures above stay as measured:
  October is no longer unseen for these fixes, so the next benign window is the check.

## Compared with GuardDog

Datadog's open-source scanner GuardDog 3.2.0 on the same releases, offline, source-code rules only
([summary](results/guarddog-summary.md)). Its `high_risk` label is compared with our `block`, and
`suspicious` or worse with our `caution or block`, a mapping fixed before the run.

| | PhantomGate | GuardDog |
|---|---|---|
| Held-out malware blocked (887) | 25.4% (22.6–28.3) | **61.0%** (57.7–64.1) |
| Held-out malware flagged | 67.1% (63.9–70.1) | 71.6% (68.5–74.5) |
| Legitimate October releases blocked (985) | **0.2%** (0.1–0.7) | 3.1% (2.2–4.4) |
| Legitimate October releases flagged | **0.4%** (0.2–1.0) | 5.4% (4.1–7.0) |

- **GuardDog blocks far more malware, but this data favours it.** Datadog found most samples in
  its dataset with GuardDog's own rules, so its catch rate here is an upper bound.
- **GuardDog raises 13 to 15 times as many false alarms**, almost all on PyPI (6.2% of legitimate
  PyPI releases labelled `high_risk`). At point estimates, if 1% of new releases are malware, about 56%
  of PhantomGate's blocks would be malware and about 16% of GuardDog's.
- **They miss different things.** Of the held-out malware, 566 are flagged by both, 29 by
  PhantomGate only, 69 by GuardDog only and 223 by neither.
- Our malware figures are the frozen `8a15b04` rules from the single test run, and our October
  figures were measured before that window's two fixes, so neither was tuned on these releases.
  Four malware samples timed out in GuardDog and are left out.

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
