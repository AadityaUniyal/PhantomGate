# static-v3 notes (27 Dec 2026)

`static-v3` was designed after the test set was spent on `static-v2`, using dev and benign only.
Full numbers: [dev](dev-static-v3-summary.md) and [benign](benign-static-v3-summary.md).
**Its recall is a dev figure, not a held-out one** (Deviation 7 in the [protocol](../README.md)).

## Probing before building

After the test run, the plan was to add a signal for code that runs on import. Before writing
it, [`probe.py`](../probe.py) counted candidate signals on the dev set and on a random 390 of
the benign new releases (counts only, no code printed):

| Candidate | Malware (dev) | Legitimate (benign sample) | Kept? |
|---|---|---|---|
| Network or shell calls in code that runs on import, npm | 17.8% | 12.9% | **No:** almost no separation |
| Same, PyPI | 15.8% | 5.1% | **No:** weak, and only 2 of the 43 PyPI misses have it |
| `npm publish` / `twine upload` in the package's own code | 193 of 523 npm | 1 of 194 npm | **Yes** → `self_publish` |
| Network or shell use in install-time code | 262 / 285 of 1,024 | 2 / 2 of 985 new, plus esbuild and coverage | **Yes, with a second indicator** → `recon_at_install` |

What the npm misses turned out to be:

- 193 of the 261 npm samples that `static-v2` said nothing about contain a publish command in
  their own code. 139 of them are near-identical Next.js app shells whose `auto.js` bumps the
  version and republishes. This is self-replicating registry spam. Judging by the dependency
  names (packages that list each other), it is probably token farming, but that wasn't verified.
- The PyPI misses are different: 42 of 43 ship a wheel, so nothing runs at install. Half have
  network code, but inside functions the victim has to call. That remains unsolved.

## What changed

1. **`self_publish`** (40, never decisive): a publish command in a code file of the package. It
   ignores package.json scripts, tests, and `scripts/`, `tools/`, `ci/`, `.github/` folders, unless
   install-time code runs them. The first version also matched five legitimate maintainers'
   release scripts and test files on the benign set. All 195 dev matches sit in root-level files,
   so excluding those folders cost no recall.
2. **`recon_at_install`** (decisive): install-time code, including inline hook commands, that
   contacts the network or runs commands **and** reads who the machine belongs to (host name,
   user name, `userInfo`, network interfaces) or uses a bare-IP URL. Platform and architecture
   checks don't count, because binary downloaders use them to pick a build.

## Results

| | static-v2 | static-v3 | hook-only |
|---|---|---|---|
| Dev recall, `block` (1,024) | 27.4% | **37.2%** (34.3–40.2) | – |
| Dev recall, `caution` or `block` | 69.2% | **88.2%** (86.1–90.0) | 65.7% |
| Dev, no signal at all | 304 | 110 | – |
| Benign FPR, `block` (new releases) | 1 / 985 | 1 / 988 (same release) | – |
| Benign FPR, `caution` or `block` | 1.4% | 1.5% (0.9–2.5) | 1.3% |
| Hard cases flagged (40 popular packages) | 8 | 8, none blocked | 8 |

- No dev verdict went down. All 100 new blocks (88 npm, 12 PyPI) come from `recon_at_install`,
  which fired on no legitimate release.
- 194 samples moved from `safe` to `caution`, almost all through `self_publish`. The one benign
  release it flags, `@phiphi/npm-trust`, is a publishing tool, so the warning describes it correctly.

**With and without the spam.** All 195 `self_publish` samples reach `caution` and none `block`.
Leaving them out (829 samples), `static-v3` blocks **46.0%** (42.6–49.4) and flags **85.4%**
(82.8–87.6), against 81.1% for hook-only. So most of the headline `caution` gain is the spam
signal. On attacks, `caution` adds about 4 points over the trivial rule, and the real gain from
v3 is at `block`.

## Limits

- **Tuned and measured on the same data.** The dev recall above and the benign rate are both
  optimistic. The `scripts/` exclusion and the identity list were chosen while looking at them.
- **No held-out recall yet.** That needs malware discovered after 27 Dec 2026 (Deviation 7).
- **PyPI call-time payloads and 110 silent samples remain.** Most of the 42 silent PyPI samples
  are tiny wheels whose code runs only when a function is called.

## Next

1. Draw a new held-out set once Datadog's dataset has samples discovered after 27 Dec 2026, and
   run `static-v3` on it once.
2. Draw a fresh benign window (October 2026) for an unbiased false-positive rate.
3. For PyPI, probe what hosts call-time code contacts before adding any rule.
