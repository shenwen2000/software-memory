# Recovery and recurrence on two platforms

[中文报告](../../docs/repository-pilot.md) · [Run the live experiment](../upstream/README.md) · [Input digests](SOURCES.md) · [Windows records](win32-x64/) · [Linux records](linux-x64/)

**An upgrade can restore a project while leaving the original bug easy to reproduce.** The opposite happened too. The Prettier patch worked when we started the sequence over, yet it left an already stale cache in place in the same-version development builds.

## Cache comparisons

Each row below describes three complete rounds on each host. Every parent worked without a cache and failed after the triggering sequence. Every candidate passed the fresh and rebuild checks. The two columns below show the results that differed. The regular Prettier edit changed both the size and timestamp.

| CLI | Independent comparison | In-place recovery | Repeat from scratch on candidate |
| --- | --- | --- | --- |
| ESLint | [#21448](https://github.com/eslint/eslint/pull/21448) · `1a62ad4` → `5eb4e48` | Pass | Pass |
| ESLint | 10.16.0 → 10.17.0 | Pass | Pass |
| Stylelint | [#9713](https://github.com/stylelint/stylelint/pull/9713) · `02f81bf` → `b12c07d` | Pass | Pass |
| Stylelint | 18.2.0 → 18.3.0 | Pass | Pass |
| Prettier | [#18029](https://github.com/prettier/prettier/pull/18029) · `ae594b8` → `fe040ae` | **Fail** | Pass |
| Prettier | 3.8.4 → 3.8.5 · pre-fix control | Pass | **Fail** |
| Prettier | 3.8.5 → 3.9.0 | Pass | Pass |
| Prettier | 3.8.5 → 3.9.1 | Pass | Pass |
| Prettier | 3.8.5 → 3.10.3 | Pass | Pass |

The Prettier CLI returned zero in every lane. [The upgrade receipt](linux-x64/cache/prettier-source/upgrade.1.json) shows that the restored file still contained the unformatted bytes. [The candidate-only check](linux-x64/cache/.controls/prettier-source.1.json) succeeded. Both source revisions report `3.9.0-dev`. For the older release pair, compare the [successful upgrade](win32-x64/cache/prettier-version-control/upgrade.1.json) with the [failed repeat](win32-x64/cache/.controls/prettier-version-control.1.json). A changed version can invalidate [Prettier's cache](https://prettier.io/docs/cli#--cache).

The original issue used metadata caching. We kept deliberately colliding file size and timestamps in separate, first-round-only probes. Under 3.10.3 the metadata probe missed the edit both with and without ignoring. The content probe wrote the expected bytes. [The control record](linux-x64/cache/.controls/prettier-release.1.json) keeps this distinct from ordinary edits, which worked. See also [the dependency change in #19483](https://github.com/prettier/prettier/pull/19483/files).

## Original lab, repeated

| Case | Fresh | In place | Rebuilt |
| --- | --- | --- | --- |
| [npm / Rollup](https://github.com/npm/cli/issues/7961) 11.2.0 → 11.3.0 | Pass | **Fail** | **Fail** |
| npm / Rollup 11.2.0 → 11.9.0 | Pass | Pass | Pass |
| [TypeScript](https://github.com/microsoft/TypeScript/issues/30602) 5.9.3 retry | Pass | **Fail** | Pass with `--force` |

For npm, flags selected the other platform on the producer. The consumer then ran `npm ci` and the actual host Rollup binary in a clean directory. `npm ci` succeeded throughout. The unrecovered lockfiles had one platform entry and lacked the native package. The working ones had 19 entries. The baseline installation was shared across the two npm comparisons within a round. The TypeScript control reused incremental state after moving compiled output. It is a same-version retry.

## Conditions and exceptions

- Windows x64 and an offline Linux x64 QEMU guest on the same computer ran Node.js 24.16.0. The guest used a Debian 6.1.0-50-amd64 kernel, glibc 2.36 and an in-memory filesystem. It had no network device. Git fetch and package preparation happened on Windows. Linux-specific optional dependencies were selected during preparation. This did not exercise online installation on Linux or a native Linux CI runner.
- The [source pins](../upstream/projects.mjs) name the first parent and the merged commit. Both sides use the same runtime dependency lock. We compared the six materialized source trees and nine release directories [byte for byte](SOURCES.md) between the two environments. The actual CLIs run against disposable inputs. We did not run full upstream suites, investigate unrelated issues or estimate new defect discovery rates.
- During calibration a Windows Prettier warm-up exceeded the original 90-second limit. The final harness allows four minutes per CLI process. An initial Linux TypeScript setup failed before recording a lane. A separate diagnostic reproduced `ETIMEDOUT` at the 60-second compiler limit. We collected three new TypeScript rounds on both hosts using `--slow`, which extends timeouts only. The completed Linux npm run was retained separately. No timeouts were counted as application failures.
- Each host has 108 primary cache receipts, 27 control files and 36 original-lab receipts. The 27 additional `repeat` receipts per host expose the already recorded `candidateWarm` observations to the CLI. They add no new runs. Repeated trials and shared baselines do not estimate adoption or bug frequency.

## Offline verification

Run from the repository root. Node.js 22.13 or later is sufficient for reading the observations.

```sh
node --test lab/recordings.test.mjs
node lab/upstream/report.mjs lab/recordings/win32-x64/cache --min-rounds 3
node lab/upstream/report.mjs lab/recordings/linux-x64/cache --min-rounds 3
node memory.mjs history lab/recordings/linux-x64/baseline --min-rounds 3
node memory.mjs verify lab/recordings/linux-x64/cache/prettier-version-control --min-rounds 3 --require-repeat
```

The test exits 0 for agreement, including the known failures. Each of the four reporting commands exits 1. `memory.mjs verify` and `history` include every supplied `repeat` receipt in the result. Use `--require-repeat` when this path is essential. The original npm and TypeScript recordings have no independent repeat path. `lab/upstream/report.mjs` also verifies the controls against the receipts, harness and dependency digests. Use `--json` there to inspect the separate first-round probes.
