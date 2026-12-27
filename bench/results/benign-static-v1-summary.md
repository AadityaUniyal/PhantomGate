# Benchmark results: benign set

Engine `static-v1` · new packages first published 2026-09-01 to 2026-09-29 (end exclusive), relabel check on 2026-12-27 · 1040 releases, 11 errors.

Every release here is believed legitimate, so flagged ones are false positives. Percentages carry 95% Wilson intervals.

## False-positive rate

| Ecosystem | Subset | n | block | caution or block | hook-only baseline |
|---|---|---|---|---|---|
| npm | new | 496 | 0.0% (0.0–0.8) | 1.0% (0.4–2.3) | 1.4% (0.7–2.9) |
| pypi | new | 493 | 0.0% (0.0–0.8) | 0.8% (0.3–2.1) | 1.2% (0.6–2.6) |
| npm | hard | 20 | 0.0% (0.0–16.1) | 5.0% (0.9–23.6) | 25.0% (11.2–46.9) |
| pypi | hard | 20 | 0.0% (0.0–16.1) | 15.0% (5.2–36.0) | 15.0% (5.2–36.0) |
| all | new | 989 | 0.0% (0.0–0.4) | 0.9% (0.5–1.7) | 1.3% (0.8–2.2) |

## What fired on legitimate code

| Signal | releases (caution or block) | of all benign releases |
|---|---|---|
| `raw_ip_url` | 3 | 116 / 1029 |
| `env_harvest` (decisive) | 5 | 45 / 1029 |
| `credential_access` (decisive) | 3 | 30 / 1029 |
| `install_hook` | 5 | 17 / 1029 |
| `exfil_endpoint` (decisive) | 4 | 6 / 1029 |
| `shell_at_install` | 4 | 4 / 1029 |
| `pth_exec` | 4 | 4 / 1029 |
| `network_at_install` | 3 | 3 / 1029 |
| `archive_anomaly` | 0 | 3 / 1029 |
| `obfuscated_exec` (decisive) | 2 | 2 / 1029 |

## Precision at realistic malware rates (recall from the dev set)

Share of flagged new releases that are really malicious, if this fraction of new releases is malware.

| Malware rate | static-v1 block | static-v1 caution or block | hook-only |
|---|---|---|---|
| 1% | 100.0% (≥ 25.8%) | 29.1% (≥ 16.7%) | 33.6% (≥ 22.1%) |
| 0.1% | 100.0% (≥ 3.3%) | 3.9% (≥ 1.9%) | 4.8% (≥ 2.7%) |
| 0.01% | 100.0% (≥ 0.3%) | 0.4% (≥ 0.2%) | 0.5% (≥ 0.3%) |

**At the malware rate measured in this window.** The relabel check found these shares of the drawn new releases to be known malware:

| Ecosystem | Measured malware rate | static-v1 block | static-v1 caution or block | hook-only |
|---|---|---|---|---|
| npm | 2.8% (1.8–4.1) | 100.0% (≥ 35.7%) | 49.9% (≥ 27.6%) | 49.1% (≥ 30.1%) |
| pypi | 0.2% (0.1–0.9) | 100.0% (≥ 3.1%) | 10.6% (≥ 4.0%) | 14.8% (≥ 7.1%) |

In brackets: the same figure with recall at its 95% lower bound and the false-positive rate at its 95% upper bound. With no false positives in the sample the point estimate is 100%, so the bracket is the number to quote.

Errors: FetchError 11.
