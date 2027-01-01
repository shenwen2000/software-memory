# Software Memory

**You only wanted to look. Did you just run someone else's code?**

`npm ls`, `git status`, `yarn --version`, `npm install --dry-run`. They all sound like reading. Some of them run code from the folder you are standing in. Guess first, then watch it happen on your own computer.

```sh
node memory.mjs quiz
```

Use Node.js 22.13 or later. There is nothing to install. The quiz types eight commands for real in a temporary folder, offline, and deletes the folder afterwards. The only code it plants is [a few lines that say hello](src/quiz.mjs). They read your user name and count the names of environment variables.

Then check a folder you work in. This reads files and executes nothing.

```sh
node memory.mjs scan ../your-project
```

```text
  your-project

  Typing these in this folder runs its own code:

  npm install --dry-run
      prepare   husky   package.json:6
      To only look: add --ignore-scripts

  yarn --version   and every other yarn command
      .yarn/releases/yarn-4.6.0.cjs   .yarnrc.yml:3
      To only look: ask for the version from another folder
```

Many normal projects do this, so a result does not mean the folder is malicious. `scan` knows the patterns we have measured, so an empty result does not mean it is safe. It exits 0 when it finishes and 2 when a file could not be read. Add `--format json` to use the result elsewhere.

[What we measured, and how to only look](docs/looks.en.md) gives the quiz answers away. Play first.

**v0.2.0 preview** · [中文说明](README.zh-CN.md) · [Check an upgrade](#check-an-upgrade) · [Contribute a case](CONTRIBUTING.md) · [MIT license](LICENSE)

## Check an upgrade

**If a broken version has already saved a user's settings, can your patch still recover them?**

In our [momhq/mom #58 reproduction](lab/migrations/mom/README.md), the same patch read **4 of 4 settings** from a file written by v0.5.0. After v0.7.0 read and saved that file, the patch recovered **1 of 4**. Every read succeeded. The difference was in the values.

Software Memory compares results from the same test under different upgrade paths. It checks what survived, what recovered and whether the bug comes back when starting over on the candidate. You control the fixtures and keep your existing test runner.

[Capture your own test](docs/capture.en.md)

### Quick start

Use Node.js 22.13 or later. Run from the root of this checkout or the extracted preview archive. The demos read saved observations offline. They need no dependency install, model or credentials.

```sh
node memory.mjs demo migration
node memory.mjs demo migration --format html --out settings.html
node memory.mjs demo
```

Open `settings.html` locally for the Chinese report, or add `--lang en` for English. The archive also includes [the migration report](migration-report.html) and [the original recovery examples](recovery-report.html), ready to open in a browser. Pick a path to switch between the checks and their evidence.

The first demo uses YAML from the upstream Go configuration package and synthetic preferences, with three rounds on Windows x64 and a Linux x64 guest. The [ordinary Go test](lab/migrations/mom/contract_test.go.txt) catches the same losses when given those files. The [study](lab/migrations/README.md) separates old-writer evidence from two smaller probes using constructed inputs.

### Lockfile and build examples

In the [Rollup reproduction](https://github.com/npm/cli/issues/7961), `npm ci` exited 0 every time. With npm 11.3.0 a fresh project could run Rollup, but a project carrying the old lockfile still failed. With 11.9.0 both worked.

| Experiment | Old state | Fresh | In place | Rebuilt |
| --- | --- | --- | --- | --- |
| [npm 11.2.0 → 11.3.0](examples/npm-11.3.0/) | Failed | Passed | **Failed** | Failed |
| [npm 11.2.0 → 11.9.0](examples/npm-11.9.0/) | Failed | Passed | **Passed** | Passed |
| [TypeScript 5.9.3 retry](examples/tsc-5.9.3/) | Failed | Passed | **Failed** | Passed with `--force` |

Each row covers three rounds on Windows x64 using Node.js 24.14.0. The npm comparisons share a baseline per round. The [TypeScript case](https://github.com/microsoft/TypeScript/issues/30602) keeps the incremental build state and removes the compiled output. Only forcing a rebuild restored the entry point. These are reproductions of known issues. They tell us what happened under the recorded conditions.

### Real repository pilot

We ran the production CLIs from both sides of [ESLint #21448](https://github.com/eslint/eslint/pull/21448), [Stylelint #9713](https://github.com/stylelint/stylelint/pull/9713) and [Prettier #18029](https://github.com/prettier/prettier/pull/18029). The pilot also asks whether the original problem returns when the candidate starts over. A version change can make a stale cache unusable and still leave the original bug in place.

Read the [results and limits](lab/recordings/README.md) or [rerun the experiment](lab/upstream/README.md). These independent reproductions measure CLI behaviour on small projects. They provide no evidence of upstream adoption.

```sh
npm run test:records
node memory.mjs verify lab/recordings/linux-x64/cache/prettier-version-control --min-rounds 3 --require-repeat
```

The first command verifies the saved records, including agreement between hosts where both were tested. The second exits **1**. The old project recovered on Prettier 3.8.5, but the same bug returned when everything ran on 3.8.5. All Prettier invocations exited 0.

We also tested [the same file selection sequence with two versions of one dependency](lab/transfer/README.md). On Stylelint 17.12.0, changing `file-entry-cache` from 11.1.3 to 11.1.7 prevented new misses. Only rebuilding the affected cache restored the expected diagnostic on the original project.

### Try one batch of test results

The [starter folder](fixtures/prettier-sequence/) contains the raw observations from one Linux trial. Use it without installing Prettier. These two commands both exit 1 because the original problem returned. The first also saves a new case for later review.

```sh
node memory.mjs compare fixtures/prettier-sequence --from 3.8.4 --to 3.8.5 --require-repeat --save .local/first-case --format summary
node memory.mjs verify .local/first-case --format html --lang en --out check.html
```

Open `check.html` locally. Switch between checks and evidence, or print all paths. HTML defaults to Chinese. `--lang en` selects English. For your own suite, place the raw JSON files in one new folder. Name each file after its lane, one per observation. See [batch import](docs/capture.en.md#compare-a-whole-directory).

### Check a candidate release

```sh
node memory.mjs verify examples/npm-11.9.0 --min-rounds 3
node memory.mjs verify lab/migrations/mom/recordings/linux-x64/direct/v050-to-fix --expect preserved --require-repeat
node memory.mjs verify examples/npm-11.3.0 --format markdown
node memory.mjs history examples --format json
```

The first two exit 0. The next two exit 1 because they include the failing 11.3.0 upgrade. For automation, use `compare`, `verify` or `history`. `--format summary` gives a compact table. The demos default to this view. Use `--format text` for full details.

- The default `--expect recovery` needs a failing baseline to certify recovery. Use `--expect preserved` when the old version already works and every check must keep passing.
- Supplying any `repeat` observation makes it part of the verdict. Use `--require-repeat` to prevent a pass when the entire repeat path is absent. Earlier recordings without it still support recovery checks and say “Not tested” for the full sequence.
- Use `--require-check "rollup --version"` to catch a test omitted from every report. Repeat the flag for each exact test name. When you verify saved evidence, pass the flags again.

| Exit | Meaning |
| --- | --- |
| `0` | All required checks passed for the selected expectation. |
| `1` | A failure persists, recurs or a previously passing check regressed. |
| `2` | Evidence is missing, unstable, incomparable or invalid, or the CLI arguments are invalid. |

Confirmed failures take precedence over inconclusive results. The tutorial command `demo` exits 0 when the bundled examples load successfully, including their expected failures. Open [recovery-report.html](recovery-report.html) locally for the offline report in Chinese. Use `--out` with a new filename to save a report.

### Use existing tests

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

Add `rebuild` for a documented repair step, or `repeat` for the candidate running the original sequence from scratch. Append a complete second round with `--round 2`. Review all labels and names before sharing. The reporter retains test names, test-file digests, runtime information and simple assertion fingerprints. It omits raw assertion values, error stacks and stdout. Use synthetic or authorized test data. Existing tests run with your normal privileges.

### Optional live lab

To run the actual tools, use a new output directory for every experiment. The lab installs pinned dependencies separately from the CLI.

```sh
npm ci --prefix lab --ignore-scripts --no-bin-links --no-audit --no-fund
node lab/replay.mjs --prepare
node lab/replay.mjs --rounds 3 --out lab/.runs/npm-check
node lab/typescript.mjs --rounds 3 --out lab/.runs/ts-check
node memory.mjs history lab/.runs/npm-check
node memory.mjs verify lab/.runs/ts-check
```

Only dependency installation and cache preparation for this example require the npm registry. The [lab](lab/README.md) runs version-pinned CLIs in new scratch directories. On Windows x64 the producer selected Linux packages using npm flags and the consumer ran Rollup on Windows. We also tested the reverse path in a Linux x64 glibc guest under QEMU. The last two commands each include a known failure and are expected to exit 1 on these environments.

Each run is evidence for one environment and the behaviors actually checked. The caller supplies lane and version labels. The tool cannot certify their provenance or independently verify an entire installation. It never executes commands from reports or issue text.

## Help test the preview

Run `npm test` without installing dependencies. The most useful contribution is a small, public example where a clean run and a retry on existing state disagree. See [CONTRIBUTING.md](CONTRIBUTING.md) for the evidence to collect and what to leave out.
