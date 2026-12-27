# Benchmark results: dev set

Engine `static-v1` · dataset commit `c8768edd47d3` · seed 20261227 · split 2025-07-01 · 1024 samples, 0 errors.

Every sample is malicious, so these are recall figures; false-positive rates need the benign sets. Percentages carry 95% Wilson intervals.

## Recall

| Ecosystem | Category | n | block | caution or block | hook-only baseline |
|---|---|---|---|---|---|
| npm | compromised lib | 23 | 8.7% (2.4–26.8) | 8.7% (2.4–26.8) | 13.0% (4.5–32.1) |
| npm | malicious intent | 500 | 18.6% (15.4–22.2) | 36.8% (32.7–41.1) | 49.8% (45.4–54.2) |
| npm | all | 523 | 18.2% (15.1–21.7) | 35.6% (31.6–39.8) | 48.2% (43.9–52.5) |
| pypi | compromised lib | 1 | 0.0% (0.0–79.3) | 0.0% (0.0–79.3) | 0.0% (0.0–79.3) |
| pypi | malicious intent | 500 | 12.6% (10.0–15.8) | 38.6% (34.4–42.9) | 84.2% (80.7–87.1) |
| pypi | all | 501 | 12.6% (10.0–15.8) | 38.5% (34.4–42.9) | 84.0% (80.6–87.0) |
| all | all | 1024 | 15.4% (13.3–17.8) | 37.0% (34.1–40.0) | 65.7% (62.8–68.6) |

## Signals

Share of samples in which each signal fired, anywhere and in install-time code.

| Signal | npm | PyPI | of which install-time |
|---|---|---|---|
| `install_hook` | 252 / 523 | 421 / 501 | 673 |
| `shell_at_install` | 52 / 523 | 233 / 501 | 285 |
| `network_at_install` | 153 / 523 | 109 / 501 | 262 |
| `exfil_endpoint` (decisive) | 112 / 523 | 128 / 501 | 134 |
| `raw_ip_url` | 36 / 523 | 10 / 501 | 25 |
| `obfuscated_exec` (decisive) | 0 / 523 | 25 / 501 | 4 |
| `encoded_blob` | 0 / 523 | 21 / 501 | 15 |
| `obfuscated_js` (decisive) | 14 / 523 | 1 / 501 | 15 |
| `env_harvest` (decisive) | 2 / 523 | 7 / 501 | 8 |
| `credential_access` (decisive) | 0 / 523 | 3 / 501 | 1 |

## Coverage and cost

- No signal at all: 304 of 1024 samples (npm/malicious_intent: 241, pypi/malicious_intent: 43, npm/compromised_lib: 20).
- Package layout found: npm 523, sdist 476, wheel 25.
- Registry facts from the sample's own registry record: 1020 of 1024; the rest fall back to the archive.
- Analysis time per sample (includes reading it from git): median 0.02 s, 95th percentile 0.70 s.
