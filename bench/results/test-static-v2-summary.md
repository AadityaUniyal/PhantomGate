# Benchmark results: test set

Engine `static-v2` · dataset commit `c8768edd47d3` · seed 20261227 · split 2025-07-01 · 891 samples, 0 errors.

Every sample is malicious, so these are recall figures; false-positive rates need the benign sets. Percentages carry 95% Wilson intervals.

## Recall

| Ecosystem | Category | n | block | caution or block | hook-only baseline |
|---|---|---|---|---|---|
| npm | compromised lib | 250 | 28.0% (22.8–33.9) | 78.8% (73.3–83.4) | 75.6% (69.9–80.5) |
| npm | malicious intent | 500 | 26.6% (22.9–30.6) | 64.0% (59.7–68.1) | 62.4% (58.1–66.5) |
| npm | all | 750 | 27.1% (24.0–30.4) | 68.9% (65.5–72.1) | 66.8% (63.4–70.1) |
| pypi | compromised lib | 16 | 18.8% (6.6–43.0) | 56.2% (33.2–76.9) | 43.8% (23.1–66.8) |
| pypi | malicious intent | 125 | 16.0% (10.6–23.4) | 56.8% (48.0–65.2) | 50.4% (41.8–59.0) |
| pypi | all | 141 | 16.3% (11.1–23.3) | 56.7% (48.5–64.6) | 49.6% (41.5–57.8) |
| all | all | 891 | 25.4% (22.6–28.3) | 67.0% (63.8–70.0) | 64.1% (60.9–67.2) |

## Signals

Samples in which each signal fired anywhere, in install-time code, and as a strong match outside install-time code (decisive since static-v2).

| Signal | npm | PyPI | install-time | strong elsewhere |
|---|---|---|---|---|
| `install_hook` | 501 / 750 | 63 / 141 | 564 | 0 |
| `network_at_install` | 291 / 750 | 29 / 141 | 320 | 0 |
| `shell_at_install` | 259 / 750 | 30 / 141 | 289 | 0 |
| `exfil_endpoint` (decisive) | 160 / 750 | 18 / 141 | 122 | 59 |
| `raw_ip_url` | 114 / 750 | 21 / 141 | 66 | 0 |
| `credential_access` (decisive) | 28 / 750 | 6 / 141 | 18 | 0 |
| `obfuscated_js` (decisive) | 25 / 750 | 0 / 141 | 25 | 0 |
| `encoded_blob` | 19 / 750 | 5 / 141 | 22 | 0 |
| `env_harvest` (decisive) | 5 / 750 | 6 / 141 | 5 | 0 |
| `obfuscated_exec` (decisive) | 3 / 750 | 6 / 141 | 3 | 6 |
| `pth_exec` | 0 / 750 | 7 / 141 | 7 | 0 |

## Coverage and cost

- No signal at all: 270 of 891 samples (npm/malicious_intent: 176, pypi/malicious_intent: 53, npm/compromised_lib: 40, pypi/compromised_lib: 1).
- Package layout found: npm 750, wheel 76, sdist 65.
- Registry facts from the sample's own registry record: 889 of 891; the rest fall back to the archive.
- Analysis time per sample (includes reading it from git): median 0.02 s, 95th percentile 11.81 s.
