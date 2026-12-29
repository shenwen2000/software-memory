# Software Memory

**Will the fix work for users who already hit the bug?**

In our [Rollup reproduction](https://github.com/npm/cli/issues/7961), `npm ci` exited 0 every time. With npm 11.3.0 a fresh project could run Rollup, but a project carrying the old lockfile still failed. With 11.9.0 both worked.

Software Memory compares the same regression test on a broken project, a fresh project, an in-place upgrade and an optional rebuild. It also flags regressions in checks that passed before the upgrade.

**v0.1.0 preview** · [中文说明](README.zh-CN.md) · [Capture your own test](docs/capture.en.md) · [Contribute a case](CONTRIBUTING.md) · [MIT license](LICENSE)

## Quick start

Use Node.js 22.13 or later. Once you have the repo, the demo reads saved observations offline. It needs no dependency install, model or credentials.

```sh
git clone https://github.com/shenwen2000/software-memory.git
cd software-memory
node memory.mjs demo
```

| Experiment | Old state | Fresh | In place | Rebuilt |
| --- | --- | --- | --- | --- |
| [npm 11.2.0 → 11.3.0](examples/npm-11.3.0/) | Failed | Passed | **Failed** | Failed |
| [npm 11.2.0 → 11.9.0](examples/npm-11.9.0/) | Failed | Passed | **Passed** | Passed |
| [TypeScript 5.9.3 retry](examples/tsc-5.9.3/) | Failed | Passed | **Failed** | Passed with `--force` |

Each row covers three rounds on Windows x64 using Node.js 24.14.0. The npm comparisons share a baseline per round. The [TypeScript case](https://github.com/microsoft/TypeScript/issues/30602) keeps the incremental build state and removes the compiled output. Only forcing a rebuild restored the entry point. These are reproductions of known issues. They tell us what happened under the recorded conditions.

## Check a candidate release

```sh
node memory.mjs verify examples/npm-11.9.0 --min-rounds 3
node memory.mjs verify examples/npm-11.3.0 --format markdown
node memory.mjs history examples --format json
```

The first command exits 0. The next two exit 1 because they include the failing 11.3.0 upgrade. For automation, use `verify` or `history`.

| Exit | Meaning |
| --- | --- |
| `0` | A previously failing check recovered and the other checks passed. |
| `1` | A failure persists or a check that used to pass regressed. |
| `2` | Evidence is missing, unstable, incomparable or invalid, or the CLI arguments are invalid. |

Confirmed failures take precedence over inconclusive results. The tutorial command `demo` exits 0 when the bundled examples load successfully, including their expected failures. Open [recovery-report.html](recovery-report.html) locally for the offline report in Chinese. Use `--out` with a new filename to save a report.

## Use existing tests

Prepare the three installations yourself. Run the same approved test with Node's standard runner in each one. Use an absolute path to `capture.mjs` and a separate destination per run. Preserve the original exit status of each test process, even for the expected failure. The [walkthrough](docs/capture.en.md) includes a complete local example.

```sh
node --test --test-reporter=/path/to/capture.mjs --test-reporter-destination=/path/to/before.json regression.test.mjs
```

Place the reports in the ignored `.local/` directory under this checkout. Then import the observations and compare them.

```sh
node memory.mjs capture .local/case before --version v1 --input .local/before.json
node memory.mjs capture .local/case clean --version v2 --input .local/clean.json
node memory.mjs capture .local/case upgrade --version v2 --from v1 --input .local/upgrade.json
node memory.mjs verify .local/case --format html --out .local/evidence.html
```

You can add a `rebuild` lane under the same candidate version and append a second complete round with `--round 2`. Review all labels and names before sharing. The reporter retains test names, test-file digests, runtime information and simple assertion fingerprints. It does not include raw assertion values, error stacks or stdout. Use synthetic or authorized test data. Existing tests run with your normal privileges.

## Optional live lab

To run the actual tools, use a new output directory for every experiment. The lab installs pinned dependencies separately from the CLI.

```sh
npm ci --prefix lab --ignore-scripts --no-bin-links --no-audit --no-fund
node lab/replay.mjs --prepare
node lab/replay.mjs --rounds 3 --out lab/.runs/npm-check
node lab/typescript.mjs --rounds 3 --out lab/.runs/ts-check
node memory.mjs history lab/.runs/npm-check
node memory.mjs verify lab/.runs/ts-check
```

Only dependency installation and cache preparation require the npm registry. The [lab](lab/README.md) runs version-pinned CLIs in new scratch directories. In the Windows x64 experiment, the producer selected Linux x64 packages using npm flags and the consumer ran Rollup on Windows. The reverse path on Linux x64 glibc is unverified. The last two commands each include a known failure and are expected to exit 1 on the recorded environment.

Each run is evidence for one environment and the behaviors actually checked. The caller supplies lane and version labels. The tool cannot certify their provenance or independently verify an entire installation. It never executes commands from reports or issue text.

## Help test the preview

Run `npm test` without installing dependencies. The most useful contribution is a small, public example where a clean run and a retry on existing state disagree. See [CONTRIBUTING.md](CONTRIBUTING.md) for the evidence to collect and what to leave out.
