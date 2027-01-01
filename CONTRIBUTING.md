# Contributing to Software Memory

The most useful early feedback is a real project where a fresh install works but users who already hit a bug have a different experience. Reports where an existing test already covers everything are valuable too.

## Report a command that surprised you

`quiz` and `scan` are only useful while every line in them is true. Two kinds of reports help most. One is a command that sounds like reading but runs code from the folder. The other is a folder where `scan` is wrong, in either direction.

Share the smallest folder that shows it, the tool and version, and what you typed. Use a harmless script that leaves a file behind, never working attack code. Each folder becomes one entry in [cases.mjs](lab/looks/cases.mjs), which checks what `scan` says and what the real tool does.

## Share a small reproduction

1. Start with a public issue, a published version or a minimal project you are allowed to share. Use synthetic data and a disposable directory.
2. Explain what the original tests or shared contract already detect. Record how long it took to add the comparison and whether you used it for another release.
3. Check the same behavior on the old state, a fresh state and an in-place upgrade. Add a documented repair as `rebuild` and a candidate-only replay as `repeat` when applicable. For `--expect preserved`, include a passing round trip on the old release. Distinguish files produced by that release from hand-written inputs.
4. Share the versions, platform, commands you reviewed, round count and results. Include inconclusive runs, changed failure messages and setup failures in the count. If the OS was selected via flags, say which machine actually ran the consumer.

Use the [capture guide](docs/capture.en.md) or [中文说明](docs/capture.md). You can describe a reproduction in an issue before writing an adapter. English and Chinese are welcome.

**Keep private data private.** Do not include credentials, local usernames, customer data, private repository names, raw logs or private source code. Review test names and signatures before sharing. Use public issue links and short, sanitized result tables.

## Change the code

Use Node.js 22.13 or later. Run the core tests offline from the repository root.

```sh
npm test
npm run test:records
npm run test:live
node memory.mjs demo
node memory.mjs demo migration
node memory.mjs verify examples/npm-11.9.0 --min-rounds 3
```

`test:live` types real commands in temporary folders. It skips tools that are missing. Run `npm ci --prefix lab/looks --ignore-scripts` first to include pnpm, Yarn 4, Prettier and ESLint.

A good change includes a small regression test and describes its effect on the exit status. Keep the CLI dependency-free and keep installation or project-specific steps in the optional [lab](lab/README.md). If a report changes, compare the new output against the checked-in examples and describe the reason. Avoid committing caches, generated logs or local observations.

The preview examples cover two known issues on Windows x64. The [repository pilot](lab/recordings/README.md) adds a Linux x64 glibc guest under QEMU and compares three upstream cache fixes. An independent run on native Linux hardware or a project with different state would help. Keep evidence from different environments in separate directories.
