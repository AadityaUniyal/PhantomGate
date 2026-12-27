# Dev-set notes (27 Dec 2026)

First run of `static-v1` on the dev set, before any rule change. Numbers are in
[dev-static-v1-summary.md](dev-static-v1-summary.md). The dev set is for learning and fixing; the test set has not
been run.

## Against the success criteria

These are dev numbers, so they don't decide the claim, but they show how far off it is:

| Criterion | Target | Dev result |
|---|---|---|
| recall@caution | ≥ 80% | 37.0% (34–40) |
| recall@block | ≥ 50% | 15.4% (13–18) |

The trivial hook-only rule flags 65.7%, far more than `static-v1` reaches `caution`. That's
because an install hook alone weighs 15, below the `caution` line of 30. Hook-only also flags
every legitimate package with an install script, so its false-positive rate decides whether
it's any good. That needs the benign set.

## Why 304 samples (30%) raised no signal at all

A keyword count over the package files of those 304 samples (in memory; a rough screen, not
proof of behaviour):

| What the files contain | Samples |
|---|---|
| network and process calls | 158 |
| process calls only | 64 |
| network calls only | 43 |
| almost no code (under 200 bytes) | 31 |
| other or none of these keywords | 8 |

None of these samples has an install hook, so their code runs when the package is **imported**
(`require` / `import`), not when it's installed. `static-v1` gives network and shell calls weight
only in install-time code. That's the main failure mode, and the README's limits section already
named it as a risk. The near-empty samples are likely name-squatting placeholders, where the
"malicious" label is about intent rather than code that can be detected.

## What this means for the next engine version

- Treat code that runs on import as a second, weaker kind of install-time code: the npm `main`
  entry and the files it requires, and a Python package's top-level `__init__.py`.
- Exfiltration endpoints fired in 240 samples, but only 134 times in install-time code. Decisive
  patterns in import-time code could raise the score to `block`.
- **Do this only together with the benign set.** Import-time network code is normal in
  legitimate packages (HTTP clients, SDKs), so these changes will raise false positives. Their
  cost can't be judged from malicious samples alone.
