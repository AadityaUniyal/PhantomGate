# PhantomGate and GuardDog on the same releases

Percentages carry 95% Wilson intervals. GuardDog ran its source-code rules only, offline (see guarddog.py).

## test: malware caught

887 releases scanned by both without error. Engines: `static-8a15b04` and `guarddog-3.2.0`.

| Ecosystem | n | PhantomGate block | GuardDog high_risk | PhantomGate caution or block | GuardDog suspicious or worse |
|---|---|---|---|---|---|
| npm | 746 | 27.1% (24.0–30.4) | 60.5% (56.9–63.9) | 69.0% (65.6–72.2) | 71.4% (68.1–74.6) |
| pypi | 141 | 16.3% (11.1–23.3) | 63.8% (55.6–71.3) | 56.7% (48.5–64.6) | 72.3% (64.4–79.1) |
| all | 887 | 25.4% (22.6–28.3) | 61.0% (57.7–64.1) | 67.1% (63.9–70.1) | 71.6% (68.5–74.5) |

Flagged by both 566, PhantomGate only 29, GuardDog only 69, neither 223.

## benign-oct: legitimate releases flagged (false positives)

985 releases scanned by both without error. Engines: `static-2026.12.27` and `guarddog-3.2.0`.

| Ecosystem | n | PhantomGate block | GuardDog high_risk | PhantomGate caution or block | GuardDog suspicious or worse |
|---|---|---|---|---|---|
| npm | 498 | 0.0% (0.0–0.8) | 0.2% (0.0–1.1) | 0.0% (0.0–0.8) | 0.2% (0.0–1.1) |
| pypi | 487 | 0.4% (0.1–1.5) | 6.2% (4.3–8.7) | 0.8% (0.3–2.1) | 10.7% (8.2–13.7) |
| all | 985 | 0.2% (0.1–0.7) | 3.1% (2.2–4.4) | 0.4% (0.2–1.0) | 5.4% (4.1–7.0) |

Flagged by both 2, PhantomGate only 2, GuardDog only 51, neither 930.
