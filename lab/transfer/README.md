# One Stylelint, two cache versions

[中文结果](../../docs/repository-pilot.md#只换依赖会怎样) · [Run the full CLI comparisons](../recordings/README.md) · [Pinned dependencies](package-lock.json)

**Can a dependency update stop new misses while leaving an existing cache wrong?** We used the sequence described in [cacheable #1648](https://github.com/jaredwray/cacheable/issues/1648) to make a prediction before running it on Stylelint 17.12.0. If the cache records a change to a file skipped by the linter, a later full run can miss a real diagnostic. The earlier Stylelint 18 comparison used a different cache implementation.

## Result

Both `metadata` and `content` produced this sequence in all three rounds per host.

| Step | file-entry-cache | Exit | Findings for b.css |
| --- | --- | ---: | ---: |
| Full run after a normal edit | 11.1.3 | 2 | 1 |
| Full run after an intervening scan of a.css only | 11.1.3 | 0 | **0** |
| Fresh project containing the edited files | 11.1.7 | 2 | 1 |
| Retry on the exact stale project and cache | 11.1.7 | 0 | **0** |
| Same retry after removing only the trial's result cache | 11.1.7 | 2 | 1 |
| Complete sequence from scratch, including the subset scan | 11.1.7 | 2 | 1 |

The intended diagnostic is `block-no-empty` on line 1 of `b.css`. An exit of 2 is correct **only** with that exact diagnostic. The harness checks both file names, rejects parser and option errors, verifies the content of both stylesheets and the configuration, and never changes any user cache. `ordinaryEditExit` is the shared first control in that round.

We wrote two valid stylesheets, linted both with caching enabled, changed the second to `b {}` with a different size and modification time, then linted only the first. A final full scan should flag the edited file. We observed an in-place miss on both platforms and both strategies. Upgrading the cache dependency alone did not repair this particular state.

## Inspect the recorded data

```sh
node --test lab/transfer/recordings.test.mjs
node memory.mjs history lab/transfer/recordings/linux-x64 --require-repeat --min-rounds 3 --format summary
node memory.mjs history lab/transfer/recordings/win32-x64 --require-repeat --min-rounds 3 --format html --out stylelint.html
```

The offline test exits 0. Both histories exit 1 because the in-place retry failed. `rebuildOnly` and `repeat` preserve the successful controls in the JSON output.

## Reproduce with real packages

Use Node.js 24.16.0 in a disposable checkout with no credentials. Installation downloads third-party dependencies. Replay runs the Stylelint CLI on disposable input and needs a writable lab directory. Use a new output directory for each run.

```sh
npm ci --prefix lab/transfer --ignore-scripts --no-bin-links --no-fund --no-audit --legacy-peer-deps
node lab/transfer/replay.mjs --out lab/.runs/stylelint17 --rounds 3
node memory.mjs history lab/.runs/stylelint17 --require-repeat --min-rounds 3
```

Both copies of Stylelint come from **one installation** of 17.12.0. Its published dependency range starts at 11.1.3. We placed a different locked `file-entry-cache` next to each copy, checked module resolution and shared `flat-cache` 6.1.25 and all other dependencies. Stylelint's [file cache wrapper](https://github.com/stylelint/stylelint/blob/17.12.0/lib/utils/FileCache.mjs) performs the real lookups. The two dependency versions are controlled selections, not claims about the exact dependency graph in a particular user's historical installation.

The Windows x64 run and offline Debian x64 guest used the same materialized packages and Node.js 24.16.0. For each host the 30 receipts represent two strategies, five paths and three repeated rounds. This is a transfer of one known behavior across tools. It is separate from [Stylelint #9713](https://github.com/stylelint/stylelint/pull/9713), which tests referenced variables. No conclusion follows about every Stylelint 17 release, a newly discovered upstream issue or the frequency of such misses.
