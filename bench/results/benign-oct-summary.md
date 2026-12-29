# Benchmark results: benign set

Engine `static-2026.12.27` · new packages first published 2026-10-01 to 2026-10-29 (end exclusive), relabel check on 2026-12-29 · 1000 releases, 14 errors.

Every release here is believed legitimate, so flagged ones are false positives. Percentages carry 95% Wilson intervals.

## False-positive rate

| Ecosystem | Subset | n | block | caution or block | hook-only baseline |
|---|---|---|---|---|---|
| npm | new | 498 | 0.0% (0.0–0.8) | 0.0% (0.0–0.8) | 0.0% (0.0–0.8) |
| pypi | new | 488 | 0.4% (0.1–1.5) | 0.8% (0.3–2.1) | 0.2% (0.0–1.2) |
| all | new | 986 | 0.2% (0.1–0.7) | 0.4% (0.2–1.0) | 0.1% (0.0–0.6) |

## What fired on legitimate code

| Signal | releases (caution or block) | of all benign releases |
|---|---|---|
| `raw_ip_url` | 2 | 103 / 986 |
| `env_harvest` (decisive) | 0 | 47 / 986 |
| `credential_access` (decisive) | 2 | 17 / 986 |
| `archive_anomaly` | 0 | 2 / 986 |
| `obfuscated_exec` (decisive) | 1 | 2 / 986 |
| `self_publish` | 1 | 1 / 986 |
| `install_hook` | 1 | 1 / 986 |
| `exfil_endpoint` (decisive) | 1 | 1 / 986 |

Blocked releases (each needs a look: a real false positive, or malware nobody has reported):

- pypi:kinemo@0.9.0 (new): obfuscated_exec@strong
- pypi:verfy@0.2.0 (new): credential_access, exfil_endpoint@strong, raw_ip_url

## Precision at realistic malware rates (recall from the dev set)

Share of flagged new releases that are really malicious, if this fraction of new releases is malware.

| Malware rate | block | caution or block | hook-only |
|---|---|---|---|
| 1% | 64.9% (≥ 32.0%) | 68.7% (≥ 45.6%) | 86.7% (≥ 52.6%) |
| 0.1% | 15.5% (≥ 4.5%) | 17.9% (≥ 7.7%) | 39.3% (≥ 9.9%) |
| 0.01% | 1.8% (≥ 0.5%) | 2.1% (≥ 0.8%) | 6.1% (≥ 1.1%) |

**At the malware rate measured in this window.** The relabel check found these shares of the drawn new releases to be known malware:

| Ecosystem | Measured malware rate | block | caution or block | hook-only |
|---|---|---|---|---|
| npm | 1.2% (0.7–2.3) | 100.0% (≥ 38.1%) | 100.0% (≥ 58.0%) | 100.0% (≥ 42.1%) |
| pypi | 1.0% (0.5–2.0) | 44.8% (≥ 16.5%) | 52.5% (≥ 29.6%) | 80.6% (≥ 41.4%) |

In brackets: the same figure with recall at its 95% lower bound and the false-positive rate at its 95% upper bound. With no false positives in the sample the point estimate is 100%, so the bracket is the number to quote.

Errors: FetchError 14.
