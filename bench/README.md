# Detection benchmark: protocol

How well does the static analyzer catch real malicious packages, and how often does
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
| **Static analyzer** | This analyzer, offline mode (below) | The system under test. The rules used for the test run are frozen at commit `8a15b04` (Deviation 6); later changes are in Deviation 7 |
| **Hook-only** | Positive whenever an install hook or `.pth` exists | Shows what the rules add over "it runs code at install" |
| **GuardDog** | Datadog's open-source scanner (Apache-2.0), 3.2.0 from its official image pinned by digest, local-archive scan with no network (source-code rules only) | **Biased in its favour:** Datadog says most dataset samples were found by GuardDog rules. Report its recall but don't claim a win over it on this data. Compare on the benign sets and on misses instead. |
| Existence check | "Does the name exist on the registry?" | Not run. Its recall on registered malware is 0 by construction, which is the motivation for the project. |

The CLI's metadata engine is left out because it needs live registry metadata,
which no longer exists for deleted releases.

## Offline mode

`analyse()` fetches from registries, so it can't read a deleted release.
`analyse_archives()` runs the same `archive.read`, `context_for`, `scan` and `score` path on a
sample held in memory. The sample is decrypted in memory only and never written to disk.

- **Package directory:** each sample is an encrypted zip of the unpacked package inside wrapper
  folders: `tmp/<random>/<name>/package/` for npm, `<name>-<version>/` or a wheel's folders for
  PyPI. `bench/run.py` finds the package directory from file names alone and passes it as
  `root`.
- **Registry facts:** most samples also carry the registry's own record of the release
  (`package_info-*.json`). npm install scripts are taken from it, and for PyPI it gives the list
  of release files, which shows whether a wheel existed. So the verdict uses the same facts as
  production. When the record is missing, the run falls back to the tarball's `package.json`
  and to the layout of the sample. The summary reports how many samples used each source.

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

**Result (one test run, 27 Dec 2026): the claim does not hold.** recall@block is
25.4% (22.6–28.3) and recall@caution 67.0% (63.8–70.0), both below target; FPR@block is 0.1%
(1 of 985, upper bound 0.6%), within target but optimistic (Deviation 6). The responsible limit is
code that runs on import, which install-time rules can't see; it is larger on later PyPI malware,
which ships more wheels. See [RESULTS.md](RESULTS.md).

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

## Layout

```
bench/
  README.md        this protocol
  make_sets.py     draws sets/dev.jsonl and sets/test.jsonl from the dataset's file list
  make_benign.py   draws sets/benign.jsonl from new packages in a past window, with the relabel check
  sets/            one sample per line (name, version, category, date, git blob id) + meta.json
  run.py           the analyzer and the hook-only baseline -> results/<set>.jsonl
  report.py        recall with intervals, signals, coverage -> results/<set>-summary.md
  guarddog.py      GuardDog in Docker on the same set -> results/guarddog-<set>.jsonl
  compare.py       both tools side by side -> results/guarddog-summary.md
  RESULTS.md       what the runs found
  results/         committed per-sample verdicts and summaries, no code
```

To reproduce, make a partial clone without a checkout (some dataset paths are invalid on
Windows) and point the scripts at it:

```bash
git clone --filter=blob:none --no-checkout https://github.com/DataDog/malicious-software-packages-dataset.git <dir>
python bench/make_sets.py <dir>
python bench/run.py dev <dir> && python bench/report.py dev
python bench/make_benign.py <dir> && python bench/run.py benign && python bench/report.py benign
# a later window, as a separate set (it must have closed more than 60 days before the draw)
python bench/make_benign.py <dir> --start 2026-10-01 --end 2026-10-29 --name benign-oct
python bench/run.py benign-oct && python bench/report.py benign-oct
# GuardDog on the same releases (needs Docker), then the side-by-side summary
python bench/guarddog.py test <dir> && python bench/guarddog.py benign-oct
python bench/compare.py test benign-oct
```

## Deviations

All of these were made before any test-set run, because the data forced them.

1. **Sample format.** Samples are unpacked packages inside wrapper folders, not the original
   archives. Offline mode takes a `root` directory, and registry facts come from the sample's own
   registry record (see *Offline mode*). This removes two validity threats that the first
   draft listed.
2. **Sample identity.** Samples are identified by their git blob id, a SHA-1 of the encrypted
   zip that the dataset's history pins, instead of a separate SHA-256.
3. **Smaller test sets for PyPI.** After the split date there are only 125 PyPI
   malicious-intent names (after removing names already seen before the split, so the test
   set holds no near-duplicates of dev) and 16 compromised PyPI names. All of them are used,
   and their intervals are wider. Before the split there are only 23 compromised npm names and
   1 compromised PyPI name, so the dev set has few compromised samples.
4. **Accidental bulk fetch.** While indexing, `git ls-tree --long` made the partial clone fetch
   every sample to report its size. It was stopped after about 280 MB. The fetched samples stayed
   encrypted inside git's object store, and nothing was extracted or run. The scripts list files
   without sizes.
5. **Benign window in the past.** The window is 1–28 September 2026, which closed more than 60
   days before the draw, so the relabel check ran at once instead of two months later.
   Candidates came from PyPI's changelog and npm's replication feed. The npm feed lists a package
   at its latest change only, so npm packages created in the window but updated after it are
   under-sampled. Malicious records were checked through OSV's batch API, which includes the
   OSSF data, plus Datadog's manifest.
6. **Rules revised on dev and benign before the test run** (frozen at commit `8a15b04`). The
   changes came from the dev misses and from comparing signals between dev and the benign set.
   Because the benign set was looked at while choosing them, its false-positive rate is
   optimistic. The test set had not been run, so its recall stays unbiased.
7. **Rules revised again after the test run** (`static-2026.12.27`). The test set is spent, so
   these changes were made on dev and benign only, and they have no unbiased recall yet. Quoting
   one needs a new held-out set (malware discovered after 27 Dec 2026), and an unbiased
   false-positive rate needs a benign window nobody has looked at.
8. **GuardDog run** (built 1 Jan 2027). GuardDog 3.2.0 scans each archive offline in its
   official Docker image; dataset samples go in still encrypted and GuardDog opens them itself.
   Without the registry its metadata rules (typosquatting, maintainer e-mail domains) don't run.
   Mapping, fixed before the run: `high_risk` against `block`, `suspicious` or `high_risk`
   against `caution or block`; a release with several archives takes its worst label. It runs
   on the held-out test set, which changes no rule of ours, and on the October benign window,
   where our figures are the ones measured before that window's two fixes.
