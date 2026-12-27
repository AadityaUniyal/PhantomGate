# Benchmark results: benign set

Engine `static-v3` · new packages first published 2026-09-01 to 2026-09-29 (end exclusive), relabel check on 2026-12-27 · 1040 releases, 12 errors.

Every release here is believed legitimate, so flagged ones are false positives. Percentages carry 95% Wilson intervals.

## False-positive rate

| Ecosystem | Subset | n | block | caution or block | hook-only baseline |
|---|---|---|---|---|---|
| npm | new | 495 | 0.0% (0.0–0.8) | 1.6% (0.8–3.2) | 1.4% (0.7–2.9) |
| pypi | new | 493 | 0.2% (0.0–1.1) | 1.4% (0.7–2.9) | 1.2% (0.6–2.6) |
| npm | hard | 20 | 0.0% (0.0–16.1) | 25.0% (11.2–46.9) | 25.0% (11.2–46.9) |
| pypi | hard | 20 | 0.0% (0.0–16.1) | 15.0% (5.2–36.0) | 15.0% (5.2–36.0) |
| all | new | 988 | 0.1% (0.0–0.6) | 1.5% (0.9–2.5) | 1.3% (0.8–2.2) |

## What fired on legitimate code

| Signal | releases (caution or block) | of all benign releases |
|---|---|---|
| `raw_ip_url` | 3 | 116 / 1028 |
| `env_harvest` (decisive) | 3 | 45 / 1028 |
| `credential_access` (decisive) | 1 | 30 / 1028 |
| `install_hook` | 17 | 17 / 1028 |
| `exfil_endpoint` (decisive) | 2 | 6 / 1028 |
| `shell_at_install` | 4 | 4 / 1028 |
| `pth_exec` | 4 | 4 / 1028 |
| `network_at_install` | 3 | 3 / 1028 |
| `archive_anomaly` | 0 | 3 / 1028 |
| `obfuscated_exec` (decisive) | 1 | 2 / 1028 |
| `self_publish` | 1 | 1 / 1028 |

Blocked releases (each needs a look: a real false positive, or malware nobody has reported):

- pypi:devin-agi@4.0.0 (new): credential_access, env_harvest, exfil_endpoint, exfil_endpoint@strong, obfuscated_exec@strong, raw_ip_url

## Precision at realistic malware rates (recall from the dev set)

Share of flagged new releases that are really malicious, if this fraction of new releases is malware.

| Malware rate | static-v3 block | static-v3 caution or block | hook-only |
|---|---|---|---|
| 1% | 78.8% (≥ 37.8%) | 37.0% (≥ 25.9%) | 33.5% (≥ 22.1%) |
| 0.1% | 26.9% (≥ 5.7%) | 5.5% (≥ 3.3%) | 4.8% (≥ 2.7%) |
| 0.01% | 3.5% (≥ 0.6%) | 0.6% (≥ 0.3%) | 0.5% (≥ 0.3%) |

**At the malware rate measured in this window.** The relabel check found these shares of the drawn new releases to be known malware:

| Ecosystem | Measured malware rate | static-v3 block | static-v3 caution or block | hook-only |
|---|---|---|---|---|
| npm | 2.8% (1.8–4.1) | 100.0% (≥ 57.7%) | 60.2% (≥ 42.8%) | 49.1% (≥ 30.1%) |
| pypi | 0.2% (0.1–0.9) | 28.9% (≥ 6.0%) | 13.7% (≥ 7.0%) | 14.8% (≥ 7.1%) |

In brackets: the same figure with recall at its 95% lower bound and the false-positive rate at its 95% upper bound. With no false positives in the sample the point estimate is 100%, so the bracket is the number to quote.

Errors: FetchError 12.
