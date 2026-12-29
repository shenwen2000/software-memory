# Contributing to Software Memory

The most useful early feedback is a real project where a fresh install works but users who already hit a bug have a different experience. Reports where an existing test already covers everything are valuable too.

## Share a small reproduction

1. Start with a public issue, a published version or a minimal project you are allowed to share. Use synthetic data and a disposable directory.
2. Explain what the original tests or shared contract already detect. Record how long it took to add the comparison and whether you used it for another release.
3. Check the same observable behavior on a broken state, a fresh state and an in-place upgrade. Add a manual rebuild only if it describes a real recovery step. Include a check for data that should be preserved.
4. Share the versions, platform, commands you reviewed, round count and results. Include inconclusive runs, changed failure messages and setup failures in the count. If the OS was selected via flags, say which machine actually ran the consumer.

Use the [capture guide](docs/capture.en.md) or [中文说明](docs/capture.md). You can describe a reproduction in an issue before writing an adapter. English and Chinese are welcome.

**Keep private data private.** Do not include credentials, local usernames, customer data, private repository names, raw logs or private source code. Review test names and signatures before sharing. Use public issue links and short, sanitized result tables.

## Change the code

Use Node.js 22.13 or later. Run the core tests offline from the repository root.

```sh
npm test
node memory.mjs demo
node memory.mjs verify examples/npm-11.9.0 --min-rounds 3
```

A good change includes a small regression test and describes its effect on the exit status. Keep the CLI dependency-free and keep installation or project-specific steps in the optional [lab](lab/README.md). If a report changes, compare the new output against the checked-in examples and describe the reason. Avoid committing caches, generated logs or local observations.

The examples cover two known issues on Windows x64. A first independent run of the npm experiment on Linux x64 glibc would help establish what transfers across platforms. Keep evidence from different environments in separate directories.
