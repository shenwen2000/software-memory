# Which commands run the folder's code

[Home](../README.md) · [中文](looks.md)

This page gives the quiz answers away. Run `node memory.mjs quiz` first.

## What we measured

**Runs** means we typed the command in a prepared folder, the folder's own code left a mark, and the same folder without the hook stayed quiet.

| Command | Result | What the folder uses | Measured with |
| --- | --- | --- | --- |
| `yarn --version` and other yarn commands | Runs | `yarn-path` in `.yarnrc` or `yarnPath` in `.yarnrc.yml`. Yarn 2 and later also load `plugins` | yarn 1.22.22, 4.19.0 |
| `npm install --dry-run` | Runs | The `preinstall`, `install`, `postinstall`, `prepublish`, `preprepare`, `prepare` and `postprepare` scripts | npm 10.9.2, 11.9.0, 12.2.3 |
| `npm pack --dry-run` | Runs | The `prepack`, `prepare` and `postpack` scripts | npm 10.9.2, 11.9.0, 12.2.3 |
| `git status` | Runs when someone else made the `.git` folder | `core.fsmonitor` or a `filter` in `.git/config`, or the `post-index-change` hook | git 2.45.1 |
| `git diff` | Same condition | `diff.external` or a `textconv` in `.git/config` | git 2.45.1 |
| `pnpm list`, `pnpm why`, `pnpm outdated` | Runs | `.pnpmfile.cjs`, `.pnpmfile.mjs`, or `pnpmfile` in `pnpm-workspace.yaml` | pnpm 12.31.0 |
| `dotnet list package` | Runs | A project target hooked into restore | .NET SDK 10.0.405 |
| `dotnet --version` | Runs | `sdk.paths` in `global.json`, pointing at an SDK inside the folder | .NET SDK 10.0.405 |
| `prettier --check .` | Runs | A JavaScript or TypeScript settings file, or a local plugin named in the settings | Prettier 3.10.3 |
| `eslint .` | Runs | `eslint.config.*` | ESLint 10.17.0 |
| `pip install --dry-run .` | Runs | `setup.py`, or `backend-path` in `pyproject.toml` | pip 24.0 |
| `npm --version`, `npm ls`, `npm run`, `npm config list` | Stayed quiet | We planted 24 script names and an `.npmrc` that names programs | npm 10.9.2, 11.9.0, 12.2.3 |

Most of these are documented features. npm is different. Its manual says that [`--dry-run` makes no changes](https://docs.npmjs.com/cli/v11/commands/npm-install#dry-run) and only reports what it would have done.

## How to only look

| Instead of | Do this |
| --- | --- |
| `npm install --dry-run` | Add `--ignore-scripts` |
| `npm pack --dry-run` | Add `--ignore-scripts` with npm 11 or later. npm 10 still runs `prepare` |
| `yarn --version`, `dotnet --version` | Ask from another folder |
| `pnpm list` | Add `--ignore-pnpmfile` |
| `prettier --check .` | Add `--no-config`. It then ignores the project's style settings |
| `git status` or `git diff` in a folder someone sent you | Run `git clone --no-local <folder> <new-folder>` and look in the copy |
| The others | Open the file that `scan` names and read it first |

## Limits

- **Quiet is not a guarantee.** It means the hooks we tried did not work.
- **`cmd.exe` is a special case.** If the folder contains `npm.cmd`, typing `npm` runs that file. The same goes for any other command. PowerShell and bash did not do this.
- **Cloning helps, with one exception.** A project you cloned yourself does not bring the author's `.git/config`. But a repository can hide in a subfolder, and `git status` runs its program once you enter that subfolder. `git config --global safe.bareRepository explicit` makes git refuse it.
- **`scan` reads the top folder only.** It does not follow workspaces or subfolders.
- **Platforms.** Everything was measured on Windows x64. The npm and yarn results were repeated on Debian Linux x64 in a virtual machine. macOS has not been measured yet.

## Use it from another program

`scanFiles` in `src/scan.mjs` does not have to read the disk. Hand it the files yourself, for example the files of one Git commit. Check the old and the new commit, and you know which commands a change makes run more code.

## How it is checked

[cases.mjs](../lab/looks/cases.mjs) holds one small folder per claim, including look-alikes that must stay quiet. `npm test` checks what `scan` says about each folder. [live.test.mjs](../lab/looks/live.test.mjs) then types the command in the same folder with the real tool. Both have to agree.

```sh
npm ci --prefix lab/looks --ignore-scripts --no-audit --no-fund
npm run test:live
```

The first command downloads pinned versions of pnpm, Yarn 4, Prettier and ESLint. Git, .NET and Python come from your computer, and missing ones are skipped. [Yarn 1.22.22](../vendor/README.md) ships with this project so that everyone can try the yarn question.
