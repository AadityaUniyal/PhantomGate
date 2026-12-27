# Detection benchmark: protocol

How well does the static analyzer (`static-v1`) catch real malicious packages, and how often does
it flag legitimate new ones? This file fixes the method **before** any sample is run, so the
results can't be tuned to look good afterwards. Changes after the first test run are listed under
*Deviations* with the reason.

## Questions

1. **Recall:** what share of known-malicious npm and PyPI releases reach `block`? What share reach
   at least `caution`?
2. **False positives:** what share of ordinary, newly published packages reach `block` or `caution`?
3. **Baselines:** do the rules beat a trivial "has an install hook" rule and the open-source
   scanner GuardDog?
4. **Failure analysis:** which malware gets through, and why?

## Data

### Malicious: Datadog's malicious-software-packages-dataset

[DataDog/malicious-software-packages-dataset](https://github.com/DataDog/malicious-software-packages-dataset)
(Apache-2.0, attribution required):

- It is the only open source of actual malicious npm and PyPI archives. OSSF
  `malicious-packages` holds reports only, and registries delete malicious releases.
- Samples are encrypted zips under
  `samples/<ecosystem>/<category>/<name>/<version>/<discovery-date>-<name>-v<version>.zip`.
  There are two categories: *malicious intent* (published to attack) and *compromised* (a
  hijacked version of a real package).
- **Pin:** record the dataset commit SHA in `results/`.

**Sampling:**

- From each ecosystem, draw at random, with a fixed seed:
  - 500 malicious-intent samples;
  - every compromised sample, up to 250.
- Deduplicate by name, keeping the oldest version. Thousands of copies of one campaign would
  otherwise dominate the score.

**Split by discovery date:**

- **Dev set:** discovered before 2025-07-01. Rules may be inspected and fixed against it.
- **Test set:** discovered on or after 2025-07-01. It is run **once**, after the rules are frozen
  and tagged.

A rule fixed because of a dev-set miss counts only if it also holds on the test set. That is the
point of the split.

### Benign: what the analyzer will really see

Popular packages are the easy case. The watcher's real input is **new, obscure** packages.

| Set | Size | How it's drawn |
|---|---|---|
| New packages | 500 npm + 500 PyPI | Random releases first published in a fixed 4-week window, taken from the registries' public change and new-package feeds |
| Hard cases | the existing 40 | Binary downloaders, SSH/cloud clients, `.pth` users ([analyzer README](../analyzer/README.md#measured-so-far)) |

**Label noise:** a "benign" release might be malware nobody has caught yet. 60 days after the
window closes, re-check each release:

- **Malicious:** still listed in the Datadog or OSSF data, or deleted by the registry for
  malware. These are relabelled, and every relabel is reported.
- **Unknown:** removed for other reasons. These are dropped.

## Systems compared

| System | What it is | Notes |
|---|---|---|
| **static-v1** | This analyzer, offline mode (below) | The system under test |
| **Hook-only** | Positive whenever an install hook or `.pth` exists | Shows what the rules add over "it runs code at install" |
| **GuardDog** | Datadog's open-source scanner (Apache-2.0), pinned version, local-archive scan | **Biased in its favour:** Datadog says most dataset samples were found by GuardDog rules. Report its recall but don't claim a win over it on this data. Compare on the benign sets and on misses instead. |
| Existence check | "Does the name exist on the registry?" | Not run. Its recall on registered malware is 0 by construction, which is the motivation for the project. |

The CLI's metadata engine (`metadata-v2`) is left out because it needs live registry metadata,
which no longer exists for deleted releases.

## Offline mode (code change needed)

`analyse()` fetches from registries, so it can't read a deleted release. The benchmark adds
`analyse_archives(ecosystem, [(filename, bytes)])`. It runs the same `archive.read`,
`context_for`, `scan` and `score` path on bytes from a sample, decrypted in memory and never
written to disk. Known differences from production, reported as threats to validity:

- **npm:** install scripts come from the tarball's `package.json`, not the registry manifest.
  These are usually identical, but an attacker can make them differ.
- **PyPI:** a sample is one artifact. `has_wheel` is set from that artifact, so for an sdist,
  `setup.py` counts as install-time code even if the real release also shipped a wheel.
- **Sample format:** if a sample zip holds unpacked files rather than the original archive, the
  adapter builds the listing from the zip members. The first dev sample decides which case
  applies, and the result is written down here.

## Metrics

The unit is one release. Positives are malicious, and the threshold is stated with every number.

- **Recall@block** and **recall@caution**, per ecosystem and per category, with 95% Wilson
  intervals.
- **FPR@block** and **FPR@caution** on the new-packages set (the headline) and on the hard cases.
- **Precision at realistic base rates:** the benchmark is about 50% malicious, far above the
  real rate. Precision is reported for assumed base rates of 1%, 0.1% and 0.01% of new releases,
  computed from recall and FPR, rather than as the benchmark's raw precision.
- **Per rule:** hits on malicious and on benign releases for each signal, to show which rules
  carry the result and which only add noise.
- **Cost:** median and 95th-percentile analysis time per release.

## Success criteria (decided now)

The project's claim holds on the **test set** if both are true:

- recall@caution ≥ 80%, and recall@block ≥ 50%, with each lower bound reported;
- FPR@block ≤ 1% on new packages.

If not, the write-up says so and names the rules or limits responsible. A miss is a result.

## Failure analysis

For every missed test-set sample in a random 50, record one primary reason:

- payload downloaded later;
- obfuscation not covered;
- runs only on import, not at install;
- install script not detected;
- archive unreadable;
- other.

This list is the input for the next engine version and for the case for sandboxed execution.

## Safety

- Samples are downloaded into a folder **outside the repository**. `bench/samples/` is
  git-ignored as a backstop.
- They stay as encrypted zips: decrypted in memory only, never extracted, never opened in an
  editor. Windows Defender may quarantine some; quarantined samples are recorded and excluded.
- GuardDog runs in Docker with `--network none` and the sample folder mounted read-only.
- Nothing in a sample is installed, imported or run, by either system.
- **Committed:** sample lists (ecosystem, name, version, category, SHA-256), the seed, pinned
  versions, and aggregate results. **Never committed:** archives, decrypted files, or code
  excerpts longer than the analyzer's one-line evidence.

## Layout (to be built)

```
bench/
  README.md        this protocol
  sets/            dev.jsonl, test.jsonl, benign.jsonl: labels and SHA-256, no code
  run.py           runs every system on a set, writes results/<set>-<system>.jsonl
  report.py        metrics, intervals and per-rule tables -> results/summary.md
  results/         committed aggregates, with dataset SHA and tool versions
```

## Deviations

None yet.
