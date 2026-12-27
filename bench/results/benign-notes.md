# Benign-set notes (27 Dec 2026)

First run of `static-v1` on the benign set. Numbers are in [benign-static-v1-summary.md](benign-static-v1-summary.md),
and the set itself is described in `sets/benign-meta.json`. Recall figures below come from the
dev set, so like the dev notes they guide the next engine version and decide nothing.

## The set

- 500 npm and 500 PyPI releases drawn at random from packages first published 1–28 September
  2026. That was 20,116 PyPI projects and 818 npm packages found in the window.
- Plus the 40 hard cases from the analyzer README.
- 11 releases couldn't be analysed: 7 PyPI releases with no downloadable archive, and 4 npm
  releases over the 50 MB cap or timed out. That leaves 989 new releases.
- **The relabel check found malware among the "new" packages:** 22 of 800 npm candidates
  (2.8%, 95% interval 1.8–4.1%) and 2 of 800 PyPI candidates (0.2%) are known malicious. 3 of
  those npm packages were still listed on 27 Dec. This is a measured malware rate for the
  analyzer's real input, which the precision table uses.

## Against the success criteria

| Criterion | Target | Result |
|---|---|---|
| FPR@block on new packages | ≤ 1% | **0 of 989** (upper bound 0.4%) |
| FPR@caution on new packages | (reported) | 0.9% (0.5–1.7%) |

`block` is precise but rare. At npm's measured malware rate, a block is right at least about
36% of the time (cautious bound), and it catches about 15% of malware (dev). `caution` adds
little: the hook-only rule flags 1.3% of new packages against `static-v1`'s 0.9%, but catches
65.7% of dev malware against 37.0%. At npm's malware rate the two have about the same precision
(49% and 50%). So for `caution`, the trivial rule is as good as or better than the current
scoring.

## Which signals separate malware from legitimate code outside install time

The dev notes proposed weighing code that runs on import. This table shows which signals can
safely count outside install-time code:

| Signal, outside install-time code | Malicious (dev, 1,024) | Benign (1,029) | Verdict |
|---|---|---|---|
| `exfil_endpoint` | 106 | 6 | **strong**: worth promoting |
| `obfuscated_exec` | 21 | 2 | strong but rare |
| `encoded_blob` | 6 | 0 | rare |
| `raw_ip_url` | 21 | 115 | noise |
| `env_harvest` | 1 | 45 | noise: legitimate config code reads the environment |
| `credential_access` | 2 | 30 | noise: SSH and cloud clients read these paths |

## What this means for the next engine version

1. **An install hook alone should reach `caution`.** It's the single best signal measured so far:
   on the dev set it beats `static-v1`'s `caution` on recall at a similar false-positive rate.
   The cost falls on established packages with native builds: hook-only flags 5 of the 20 npm
   hard cases (25%). That's acceptable for a warning, not for a block.
2. **Exfiltration endpoints and decode-and-run should count wherever they appear**, not only in
   install-time code. That reaches some of the import-time malware without the noise of
   environment and credential reads.
3. **Environment and credential reads stay install-time only.** Outside install time they appear
   in legitimate packages 15–45 times as often as in malware.
4. Tune against dev and benign together, freeze the engine as `static-v2`, then run the test set
   once.
