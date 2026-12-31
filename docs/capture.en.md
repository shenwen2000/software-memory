# Check an existing regression test

[Home](../README.md) · [PowerShell walkthrough in Chinese](capture.md) · [Node.js test reporters](https://nodejs.org/api/test.html#test-reporters)

## Compare a whole directory

If you already have reports from an approved suite, `compare` combines import and evaluation. It reads one folder containing `before.json`, `clean.json` and `upgrade.json`. Add `repeat.json` for the full sequence on the new version and `rebuild.json` for a manual recovery. Each file has the [raw reporter shape](#bring-results-from-another-test-runner). A directory of receipts with a `lane` and a nested `report` belongs to `verify`.

```sh
node memory.mjs compare fixtures/prettier-sequence --from 3.8.4 --to 3.8.5 --require-repeat --format summary
```

This reads exactly one Linux round from the [pre-fix control](../lab/recordings/linux-x64/cache/prettier-version-control/). It returns 1 because the bug comes back. Replace the directory and version labels with your own. With `--save <new-case-dir>`, the sanitized observations are also saved for `verify`. A failed comparison still produces evidence. Archive and report output files must be fresh.

For additional rounds, use `before.2.json`, `clean.2.json` and so on for every included path. Bare filenames and `.1.json` both indicate round 1. Duplicate paths, other JSON names, links, changed environments, missing rounds and inconsistent assertions cannot pass. Keep exported reports outside the input folder.

## Try it in a new directory

Start at the repository root with Node.js 22.13 or later. The example uses [a small local fixture](../fixtures/native-check.mjs) to show the capture process. The [live lab](../README.md#optional-live-lab) exercises the real packages separately.

Run the following in an interactive POSIX shell. Two test invocations intentionally fail. Keep each exit code even when the reporter succeeds. If your shell stops on errors, run those commands individually. Pick a new path for each run so that your observations stay separate.

```sh
mkdir -p .local
mkdir .local/walkthrough

SAMPLE_STATE=broken node --test --test-reporter=./capture.mjs --test-reporter-destination=.local/walkthrough/old.json ./fixtures/native-check.mjs
node memory.mjs capture .local/walkthrough/case before --version v1 --input .local/walkthrough/old.json

SAMPLE_STATE=healthy node --test --test-reporter=./capture.mjs --test-reporter-destination=.local/walkthrough/new.json ./fixtures/native-check.mjs
node memory.mjs capture .local/walkthrough/case clean --version v2 --input .local/walkthrough/new.json

SAMPLE_STATE=broken node --test --test-reporter=./capture.mjs --test-reporter-destination=.local/walkthrough/existing.json ./fixtures/native-check.mjs
node memory.mjs capture .local/walkthrough/case upgrade --version v2 --from v1 --input .local/walkthrough/existing.json

node memory.mjs verify .local/walkthrough/case --format markdown
```

The test runs exit 1, 0 and 1. Each `capture` exits 0. The final `verify` exits 1 and reports “Still broken on existing projects”. Opening a project fails with the same assertion before and after upgrading. The project name stays intact.

## Design a real comparison

Reuse a shared contract test if you have one. Choose an observable behavior like “opens the saved document”. Add a second assertion for data that must survive, such as the document title. Check each path using the same test file, runtime and host architecture. Prepare each path independently using disposable copies of permitted data.

| Label | Prepare a separate workspace | Version arguments |
| --- | --- | --- |
| `before` | Reproduce the failure, or confirm the old release reads its own output. | `--version v1` |
| `clean` | Run the candidate in a new workspace. | `--version v2` |
| `upgrade` | Start from a second copy of the affected state and upgrade in place. | `--version v2 --from v1` |
| `rebuild` | Optionally, start from that same original condition and follow the documented repair procedure. | `--version v2 --from v1` |
| `repeat` | Independently rerun the triggering sequence using the candidate. Include warm-up, edits and any save/reopen steps. | `--version v2` |

Use absolute paths for the reporter and its destination when the project is in a different directory. Running your test executes your own code with your account's permissions. Review generated tests first.

To run another trial, add `--round 2` to every capture in the second round, then continue in order up to 100. Every included path must cover every round. Start a separate case directory for another candidate. Use identical old and new version labels for a retry at the same version.

### Choose the question before collecting results

For **recovery**, include at least one stable failure on `before`. A pass on `clean` only proves the final input works without the affected state. To check for recurrence, rerun the steps that originally created the broken state. Save that result as `repeat`, with no `--from`. A missing repeat is allowed by default for older recordings. Require it for release checks.

```sh
node memory.mjs capture .local/case repeat --version v2 --input .local/candidate-sequence.json
node memory.mjs verify .local/case --require-repeat --format json
```

For **preservation**, begin with an older writer and confirm the old reader can load every value. Use `--expect preserved` when all baseline checks must pass. Read the original bytes in a fresh copy for each candidate. Testing a file already rewritten by an intermediate version answers a different question. Keep it in a different case.

```sh
node memory.mjs verify lab/migrations/mom/recordings/linux-x64/direct/v050-to-fix --expect preserved --require-repeat --min-rounds 3
node memory.mjs verify lab/recordings/linux-x64/cache/prettier-version-control --require-repeat --min-rounds 3 --format json
node memory.mjs verify examples/npm-11.9.0 --require-repeat
```

These exit 0, 1 and 2 respectively. The JSON field `cases[].recovery` describes the original paths, including preservation when requested. `cases[].repeat` reports `pass`, `recurred`, `regression`, `inconclusive` or `not-tested`. Use `exitCode` or the process status for the combined decision. A confirmed problem on a comparable check takes precedence over an unrelated unknown. Inconsistent primary versions, runtimes or rounds make the comparison inconclusive.

## Bring results from another test runner

A small adapter can map the output of an existing test to JSON. Pass that JSON to `capture --input`, or pipe it to `--input -`. The tool reads observations only. You are responsible for mapping failures to the original assertion and distinguishing setup errors.

```json
{
  "source": "checkout-regression-suite-v3",
  "runtime": "linux-x64 / runtime-1",
  "tests": [
    {"name":"can open saved document","status":"fail","signature":"missing-index"},
    {"name":"user title unchanged","status":"pass"}
  ],
  "metrics": {"exitCode":1,"hasIndex":false}
}
```

- `source` identifies the check. `runtime` identifies the environment. Use the same labels and unique test names on every path.
- For `compare`, `verify` and `history`, use `--require-check "can open saved document"` once per required test, with its exact name. If every report omits it, the result is inconclusive (exit 2) unless another problem is confirmed (exit 1). `--save` stores observations only. Supply your requirements again on each run.
- `pass` records success. `fail` requires a stable signature. A different failure is inconclusive when comparing with the original failure. `skip` and `error` can include a short `reason`.
- Optional `metrics` accept numbers and booleans. They provide context only. A successful process exit alone cannot establish recovery.
- Store raw inputs and exported reports outside the case directory. A case contains up to 500 receipts, with a 2 MiB limit per file and a 16 MiB total limit.
- The Node reporter hashes test file contents at the end of the run and fingerprints simple assertion failures. It cannot verify the version you installed, the provenance of a workspace or changes to transitive dependencies. Complex assertion values and setup errors are inconclusive.

## Before sharing

Inspect labels, test names, versions, metrics and fingerprints. Hashes of predictable values can still reveal information. Keep real customer files, private paths, tokens, raw logs and confidential identifiers out of public examples. The ignored `.local/` directory helps keep test data separate from the code.
