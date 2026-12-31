# Can an old writer expose a migration bug?

[Start with five paths through one Go configuration package](mom/README.md) · [Screening log](screen.md) · [中文](../../docs/migration-study.zh-CN.md)

We screened 51 distinct public issue URLs, chose 30 from different repositories for closer reading and executed code from three of them. The screen is exploratory. Some changes are preventive or were caught in review. A linked pull request alone does not show a defect reached a release.

| Evidence | Scope of execution | Observed outcome |
| --- | --- | --- |
| [momhq/mom #58](https://github.com/momhq/mom/issues/58) | Four pinned Go configuration packages, including real writers, on Windows and a Linux guest | The patch read 4 of 4 settings from the original YAML and 1 of 4 after v0.7.0 rewrote it. |
| [wmux #981](https://github.com/openwong2kim/wmux/issues/981) · [change](https://github.com/openwong2kim/wmux/pull/982) | Two TypeScript theme modules on Windows with a constructed custom palette | The old loader retained 0 of 3 overrides. The patched loader retained all three, including after another load. The base palette stayed intact. |
| [Canasta CLI #938](https://github.com/CanastaWiki/Canasta-CLI/issues/938) · [change](https://github.com/CanastaWiki/Canasta-CLI/pull/939) | Two Python migration probes on Windows with synthetic directories | The old probe chose a wiki and an unrelated directory. The fixed probe chose only the declared wiki. We inspected the selection without moving user data. |

Each comparison ran three times. The two constructed probes demonstrate repeatable behavior in individual modules. Neither establishes a bug unique to files emitted by a historical release. The [Go comparison](mom/README.md) also includes an ordinary test using frozen fixtures.

## Decision

The proposed decision rule for automatic archiving was at least five cases among 30 diagnosed upgrade failures where a real older writer exposed a regression missed by the tests running at the time. **No case in this screen has verified evidence for all conditions.** Only one used an actual older writer. Its nine configuration tests passed on a local rerun, and historical CI coverage remains unknown. The other 29 cannot be counted as negative results either.

This set was chosen after screening and is unsuitable for estimating prevalence. Keep fixture selection manual. To revisit automation, freeze a fresh cohort of diagnosed failures before implementation, record old and candidate revisions, separate setup failures, verify the relevant historical CI checks and compare with adding the same fixtures to ordinary tests. Record hands-on setup time, inconclusive results and whether another maintainer opts in for a second release.

## Recheck locally

The following commands read saved evidence only. All should exit 0. The first command includes known failing examples and checks that the recorded observations still agree with the expected findings.

```sh
npm run test:records
node memory.mjs history lab/migrations/probes/recordings --min-rounds 3 --require-repeat
node memory.mjs demo migration
```

### Optional live probes

Follow the separate [Go instructions](mom/README.md) for old-writer comparisons. For the two smaller probes, review [the pins](probes/sources.mjs) and [the harness](probes/replay.mjs). Preparation fetches the exact upstream source revisions. Use a disposable environment without credentials. The second command executes third-party code with your permissions. Provide an absolute Python executable after `--python` if `python3` is unavailable.

```sh
node lab/migrations/probes/prepare.mjs lab/.runs/migration-sources
node lab/migrations/probes/replay.mjs --sources lab/.runs/migration-sources --out lab/.runs/migration-probes --python python3
node memory.mjs history lab/.runs/migration-probes --min-rounds 3 --require-repeat
```

The recorded probes used Windows x64, Node.js 24.14.0 and Python 3.12.16. Node strips TypeScript types and the harness adds the extension to one relative ESM import. No Electron renderer, Ansible role, container or full upstream suite runs. For Canasta the repeat path is a second independent mixed directory tree. For wmux it is a second load on candidate-generated theme data. Review the actual calls before reusing these examples.
