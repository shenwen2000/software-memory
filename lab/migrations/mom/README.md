# What survived an intermediate save?

[Study](../README.md) · [中文](../../../docs/migration-study.zh-CN.md) · [Source pins](pins.mjs) · [Ordinary Go test](contract_test.go.txt)

A successful parse can hide data loss. We used [momhq/mom #58](https://github.com/momhq/mom/issues/58) to compare the same patch on two byte sequences. One is the original YAML. The other was read and saved once by the affected release. **The patch preserved four settings from the first file and one from the second.**

## Check the recorded result offline

From the repository root, using Node.js 22.13 or later, with no dependency installation.

```sh
node memory.mjs demo migration
node memory.mjs demo migration --format html --out settings.html
node --test lab/migrations/mom/recordings.test.mjs
```

The demo displays known failures and exits 0 when all five comparisons can be evaluated. The HTML report is in Chinese. For an actual check, use `verify` or `history`. These examples exit 0, 1 and 1.

```sh
node memory.mjs verify lab/migrations/mom/recordings/linux-x64/direct/v050-to-fix --min-rounds 3 --expect preserved --require-repeat
node memory.mjs history lab/migrations/mom/recordings/linux-x64/direct --min-rounds 3 --expect preserved --require-repeat
node memory.mjs history lab/migrations/mom/recordings/linux-x64/recovery --min-rounds 3 --require-repeat
```

## What actually ran

Each historical writer started at its own defaults. A [small driver](driver.go.txt) set four synthetic preferences and called the upstream `Save`. The old reader had to recover every value. For each later reader, we checked every preference after `Load` and verified that reading alone never changed the bytes. The inputs are disposable and contain no user data.

| Writer | What the candidate received | Reader | Kept | Decision |
| --- | --- | --- | ---: | --- |
| v0.5.0 | [Original owner fields](recordings/linux-x64/direct/.inputs/v050.yaml) | v0.7.0 | 1/4 | Regression |
| v0.5.0 | Same original | [Patch](https://github.com/momhq/mom/commit/574f5ea134d01509d383aef0e3c69a9edb1bd8da) | 4/4 | Preserved |
| v0.5.0 | [After v0.7.0 loaded and saved it](recordings/linux-x64/recovery/.inputs/v050-v070.yaml) | Patch | 1/4 | Still broken |
| v0.6.0 | [Original user fields](recordings/linux-x64/direct/.inputs/v060.yaml) | v0.7.0 | 4/4 | Preserved |
| v0.6.0 | Same original | Patch | 4/4 | Preserved |

Language (`pt`), mode (`concise`) and autonomy (`balanced`) became empty in the saved file. The knowledge base expiry (`21d`) survived. The handwritten issue description suggested a different version boundary. The pinned [v0.5.0 writer](https://github.com/momhq/mom/blob/8e498bdcffa5c7e73370ae8179a49c27a9a68db9/cli/internal/config/config.go) writes `owner`, while the [v0.6.0 writer](https://github.com/momhq/mom/blob/96f1024ec54e5cdbe5ead7083bed7c37e063f07b/cli/internal/config/config.go) already writes `user`. Both versions serve as evidence.

- In the four direct comparisons, `before` reads the original with the writer's own version. `clean` writes and reads with the candidate. `upgrade` reads an exact copy of the original. `repeat` adds a candidate-only load and resave before the final read.
- The [v0.7.0 upgrade command](https://github.com/momhq/mom/blob/52e7440bc739a9602ebae25b248d8e4d7b9a62ee/cli/internal/cmd/upgrade.go) uses `Load` and `Save`. We exercised those operations in the configuration package. The recovery case begins with the resulting bad bytes. `upgrade` gives those bytes to the patch, `rebuild` gives it the original backup, and `repeat` runs the migration and resave directly on the patch starting with the same old input. Both controls kept all four. The tool neither makes backups nor repairs existing files.

We ran three rounds on Windows x64 and three in an offline Debian Linux x64 guest under QEMU. The isolated configuration packages were built with Go 1.26.12 and yaml.v3 3.0.1, with cgo disabled. Linux binaries were cross-compiled on Windows and executed in the guest. Both platforms produced identical YAML bytes and observations apart from the runtime label. The 63 receipts per host include shared baselines. They represent five related comparisons in one project. No desktop application, network service or full upgrade command ran.

## Run live with reviewed source

Use an isolated environment without secrets. These steps compile and run third-party code. Review [prepare.mjs](prepare.mjs), [replay.mjs](replay.mjs), the source pins and the Go module files first. Use fresh directory names each time. Preparation uses the Go module proxy and pinned raw GitHub sources. All subsequent runs are local.

```sh
node lab/migrations/mom/prepare.mjs lab/.runs/mom-store
node lab/migrations/mom/replay.mjs --store lab/.runs/mom-store --out lab/.runs/mom-direct --rounds 3
node lab/migrations/mom/replay.mjs --store lab/.runs/mom-store --out lab/.runs/mom-after-save --rounds 3 --through-v070
node memory.mjs history lab/.runs/mom-direct --expect preserved --require-repeat --min-rounds 3
node memory.mjs history lab/.runs/mom-after-save --require-repeat --min-rounds 3
```

Both history checks include a known failure and return 1. For offline preparation, populate the Go module cache first and supply `--sources <directory>` with `v050.go`, `v060.go`, `v070.go`, `fix.go` and the pinned v0.7.0 `config_test.go`. Source hashes must match. Optional `--empty-language` explores a synthetic boundary outside the five comparisons. Whether an empty language can arise through normal user input is unverified.

## Compare against ordinary tests

Run these commands inside the prepared store, where the Go test and three frozen fixtures are available without the Software Memory CLI.

```sh
cd lab/.runs/mom-store
go test -mod=readonly -count=1 -v ./v070
go test -mod=readonly -count=1 -v .
```

All nine [upstream configuration tests](https://github.com/momhq/mom/blob/52e7440bc739a9602ebae25b248d8e4d7b9a62ee/cli/internal/config/config_test.go) passed in the local Windows run. `TestConfigMigrationFromV06` uses `user` in its hand-written fixture. The second command deliberately fails three of six subtests. The released reader loses the old values, and both readers fail after the intermediate save. The ordinary Go test catches the same problems given the relevant inputs.

The useful distinction here is **which history was tested**. This experiment does not establish a unique detection advantage, a green run of the project's full historical CI, adoption, or that the patch promised recovery after data had been overwritten.
