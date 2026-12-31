# Can an upgrade reuse yesterday's cache?

This optional experiment runs the actual ESLint, Stylelint and Prettier CLIs on disposable two- or three-file projects. It compares a merged patch with its first parent, then compares published npm packages. It never checks out an incoming contributor branch or runs a whole upstream test suite.

## Reproduce it

Use Node.js 24.16.0, npm and Git. The optional tools have stricter Node.js requirements than the offline Software Memory CLI. Run the commands from the repository root.

For a shorter first run, compare only the published Prettier versions. This skips Git entirely. All published packages share one npm lockfile. The report includes an intentionally unfixed control and should exit 1.

```sh
node lab/upstream/prepare.mjs lab/.runs/releases --mode release
node lab/upstream/replay.mjs --store lab/.runs/releases --only prettier --mode release --out lab/.runs/prettier
node lab/upstream/report.mjs lab/.runs/prettier --only prettier --mode release --save-repeat
```

For the full nine comparisons, including the three Git revision pairs, use a separate store.

```sh
node lab/upstream/prepare.mjs
node lab/upstream/replay.mjs --out lab/.runs/cache-check --rounds 3
node lab/upstream/report.mjs lab/.runs/cache-check --min-rounds 3 --save-repeat
```

The full preparation needs GitHub and the npm registry. It creates a new store at `lab/.runs/upstream`. To choose a different location, use `prepare.mjs <new-store>` and `replay.mjs --store <store>`. Every replay needs a new output directory. Use `--rounds 1` for an initial smoke test. All three commands accept `--only eslint|stylelint|prettier` and `--mode source|release`. The preparation selector limits source downloads. Replay and report must use the same selection.

Preparation fetches pinned Git objects and checks the first parent. It copies plain production files without checkout hooks or submodules. For each source pair it checks that both runtime dependency declarations match a shared manifest and installs the corresponding lockfile. The release comparisons use separately named npm packages. Installation disables lifecycle scripts, bin links and peer resolution. `node lab/upstream/prepare.mjs --offline` checks materialized Git files and manifests against a prepared store. It does not authenticate installed dependencies or rule out additional files.

**Running the lab executes third-party code with your permissions.** Review the pins and use a disposable environment without secrets. A process environment with a short allowlist and a temporary home directory is not a security boundary. No network is needed for the replays. The core `memory.mjs` CLI only reads reports.

## What is measured

| Project | Warm the cache | Trigger the problem | Observable success |
| --- | --- | --- | --- |
| [ESLint #21448](https://github.com/eslint/eslint/pull/21448) | Allow an inline suppression of `no-console` | Set `--no-inline-config` on the unchanged source | The JSON diagnostic names `no-console` on line 2 and ESLint exits 1 |
| [Stylelint #9713](https://github.com/stylelint/stylelint/pull/9713) | Resolve `--brand` from a reference file | Remove its definition while leaving the stylesheet unchanged | Stylelint reports `no-unknown-custom-properties` for `--brand` and exits 2 |
| [Prettier #18029](https://github.com/prettier/prettier/pull/18029) | Format two files under `--cache-strategy metadata` | Ignore one file, edit it, run again, then remove the ignore entry | The restored file has the exact expected formatted bytes, the companion file is intact and Prettier exits 0 |

Each of those PRs already contains a test for the behaviour on a single version. See the [ESLint CLI tests](https://github.com/eslint/eslint/blob/5eb4e484b362db288e27ba3c2414ac306687fedf/tests/lib/cli.js), [Stylelint cache tests](https://github.com/stylelint/stylelint/blob/b12c07dbaea492fede25bdf55eb5292774b7539c/lib/__tests__/standalone-cache.test.mjs) and [Prettier cache tests](https://github.com/prettier/prettier/blob/fe040aeef90c7fc3db4514b92275e61cc5dd3b99/tests/integration/__tests__/cache.js). Our question is what happens when the candidate inherits a cache that already produced the wrong result. An ordinary integration test can ask the same question.

### Read a row

1. The old CLI must work on the final input without a cache. Warming the old cache must reproduce the issue. Both properties are checked every round.
2. **Fresh** starts the candidate with the final input and no cache.
3. **In place** gives the candidate exactly the directory in which the old CLI just failed. Paths can be cache keys.
4. **Rebuild** restores the saved post-failure bytes and timestamps at that same path, removes only the tool cache, then retries the candidate.
5. **Repeat** starts over with the candidate, including the original warm-up and edit. A version bump may rescue a user while the original sequence still fails on a new project.

Replay writes `before`, `clean`, `upgrade` and `rebuild` plus the raw controls under `.controls/`. Keep that hidden directory when copying a run. The report command checks both recovery and recurrence even without writing anything. `--save-repeat` verifies every selected case, then exposes each `candidateWarm` observation as a standard `repeat` receipt. The export is safe to repeat and refuses conflicting receipts. It collects no additional measurements.

After export, inspect a single case with `node memory.mjs verify lab/.runs/cache-check/prettier-version-control --min-rounds 3 --require-repeat`. Expect exit 1 due to recurrence on the candidate. Without export, the general CLI only sees the original paths. Keep `--require-repeat` to prevent passing a case with no repeat data.

A successful replay exits 0 when it collects all observations. A failed setup or an unexpected diagnostic produces incomplete evidence. The report returns 0 for passing recovery and repeat checks, 1 for a reproducible failure and 2 for an incomplete or incompatible experiment. An intentionally unfixed pair is included in the release set, so a complete experiment is expected to show a failure. Use `--json` for exact revisions and the separate controls.

### Why the extra Prettier cases?

The [original report](https://github.com/prettier/prettier/issues/18016) used metadata caching. [Prettier's default](https://prettier.io/docs/cli#--cache-strategy) is `content`. The ordinary edit changes both file length and modification time. We check those preconditions. In the first round only we also check an ordinary edit without the ignore step, and deliberately keep size and timestamp unchanged in three separate candidate probes. Those probes use metadata with and without ignoring, then content with ignoring. They describe an edge case and are excluded from the ordinary repeat verdict.

[Prettier's cache keys](https://prettier.io/docs/cli#--cache) include the version. The 3.8.4 → 3.8.5 comparison predates the fix and tests whether a version change alone can be misleading. We also compare 3.8.5 with 3.9.0, 3.9.1 and 3.10.3. [PR #19483](https://github.com/prettier/prettier/pull/19483/files) changed the cache dependency and removed the explicit eviction in the earlier patch. A source pair shares dependencies and may share a version string. Comparing two published releases changes more than the patch.

## How far the evidence goes

The experiments use pinned source files or released CLIs, synthetic inputs and known failures selected in advance. They do not measure the rate of new bug detection, extra coverage over all upstream tests, third-party adoption or all possible upgrade paths. Three rounds check whether these observations repeat. They are not three independent projects. The digest in each report identifies the harness and dependency lock. Anyone who can edit a report or the store can change the observations.
