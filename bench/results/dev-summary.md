# Benchmark results: dev set

Engine `static-2026.12.27` · dataset commit `c8768edd47d3` · seed 20261227 · split 2025-07-01 · 1024 samples, 0 errors.

Every sample is malicious, so these are recall figures; false-positive rates need the benign sets. Percentages carry 95% Wilson intervals.

## Recall

| Ecosystem | Category | n | block | caution or block | hook-only baseline |
|---|---|---|---|---|---|
| npm | compromised lib | 23 | 8.7% (2.4–26.8) | 13.0% (4.5–32.1) | 13.0% (4.5–32.1) |
| npm | malicious intent | 500 | 42.8% (38.5–47.2) | 90.0% (87.1–92.3) | 49.8% (45.4–54.2) |
| npm | all | 523 | 41.3% (37.2–45.6) | 86.6% (83.4–89.3) | 48.2% (43.9–52.5) |
| pypi | compromised lib | 1 | 0.0% (0.0–79.3) | 0.0% (0.0–79.3) | 0.0% (0.0–79.3) |
| pypi | malicious intent | 500 | 33.0% (29.0–37.2) | 90.0% (87.1–92.3) | 84.2% (80.7–87.1) |
| pypi | all | 501 | 32.9% (29.0–37.2) | 89.8% (86.9–92.2) | 84.0% (80.6–87.0) |
| all | all | 1024 | 37.2% (34.3–40.2) | 88.2% (86.1–90.0) | 65.7% (62.8–68.6) |

## Signals

Samples in which each signal fired anywhere, in install-time code, and as a strong match outside install-time code (decisive anywhere).

| Signal | npm | PyPI | install-time | strong elsewhere |
|---|---|---|---|---|
| `install_hook` | 252 / 523 | 421 / 501 | 673 | 0 |
| `shell_at_install` | 52 / 523 | 233 / 501 | 285 | 0 |
| `network_at_install` | 153 / 523 | 109 / 501 | 262 | 0 |
| `exfil_endpoint` (decisive) | 112 / 523 | 128 / 501 | 134 | 113 |
| `recon_at_install` (decisive) | 178 / 523 | 23 / 501 | 201 | 0 |
| `self_publish` | 193 / 523 | 2 / 501 | 1 | 0 |
| `raw_ip_url` | 36 / 523 | 10 / 501 | 25 | 0 |
| `obfuscated_exec` (decisive) | 0 / 523 | 25 / 501 | 4 | 21 |
| `encoded_blob` | 0 / 523 | 21 / 501 | 15 | 0 |
| `obfuscated_js` (decisive) | 14 / 523 | 1 / 501 | 15 | 0 |
| `env_harvest` (decisive) | 2 / 523 | 7 / 501 | 8 | 0 |
| `credential_access` (decisive) | 0 / 523 | 3 / 501 | 1 | 0 |

## Coverage and cost

- No signal at all: 110 of 1024 samples (npm/malicious_intent: 48, pypi/malicious_intent: 42, npm/compromised_lib: 20).
- Package layout found: npm 523, sdist 476, wheel 25.
- Registry facts from the sample's own registry record: 1020 of 1024; the rest fall back to the archive.
- Analysis time per sample (includes reading it from git): median 0.01 s, 95th percentile 0.15 s.
