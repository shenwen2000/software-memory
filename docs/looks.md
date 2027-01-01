# 哪些命令会执行文件夹里的代码

[返回首页](../README.zh-CN.md) · [English](looks.en.md)

这一页会剧透答案。建议先玩 `node memory.mjs quiz --lang zh`。

## 实测结果

**会执行**的意思是：在准备好的文件夹里打这条命令，文件夹自己的代码留下了记号；同一个文件夹去掉机关后再打一次，没有记号。

| 命令 | 结果 | 文件夹靠什么触发 | 实测版本 |
| --- | --- | --- | --- |
| `yarn --version` 和其他 yarn 命令 | 会执行 | `.yarnrc` 的 `yarn-path`，或 `.yarnrc.yml` 的 `yarnPath`。yarn 2 以上还会加载 `plugins` | yarn 1.22.22、4.19.0 |
| `npm install --dry-run` | 会执行 | `preinstall`、`install`、`postinstall`、`prepublish`、`preprepare`、`prepare`、`postprepare` 脚本 | npm 10.9.2、11.9.0、12.2.3 |
| `npm pack --dry-run` | 会执行 | `prepack`、`prepare`、`postpack` 脚本 | npm 10.9.2、11.9.0、12.2.3 |
| `git status` | `.git` 是别人做的才会 | `.git/config` 里的 `core.fsmonitor` 或 `filter`，或者 `post-index-change` 钩子 | git 2.45.1 |
| `git diff` | 同上 | `.git/config` 里的 `diff.external` 或 `textconv` | git 2.45.1 |
| `pnpm list`、`pnpm why`、`pnpm outdated` | 会执行 | `.pnpmfile.cjs`、`.pnpmfile.mjs`，或 `pnpm-workspace.yaml` 里的 `pnpmfile` | pnpm 12.31.0 |
| `dotnet list package` | 会执行 | 项目文件里挂在还原阶段的 Target | .NET SDK 10.0.405 |
| `dotnet --version` | 会执行 | `global.json` 的 `sdk.paths`，指向文件夹自带的 SDK | .NET SDK 10.0.405 |
| `prettier --check .` | 会执行 | 用 JavaScript 或 TypeScript 写的设置文件，或设置里写的本地插件 | Prettier 3.10.3 |
| `eslint .` | 会执行 | `eslint.config.*` | ESLint 10.17.0 |
| `pip install --dry-run .` | 会执行 | `setup.py`，或 `pyproject.toml` 里的 `backend-path` | pip 24.0 |
| `npm --version`、`npm ls`、`npm run`、`npm config list` | 没有触发 | 放了 24 种脚本名，还有一份指定了各种程序的 `.npmrc` | npm 10.9.2、11.9.0、12.2.3 |

这些大多是写在说明书里的正常功能。npm 不一样，它的说明写的是 [`--dry-run` 不做任何改动](https://docs.npmjs.com/cli/v11/commands/npm-install#dry-run)，只报告会做什么。

## 怎样才能真的只看

| 原来的命令 | 改成 |
| --- | --- |
| `npm install --dry-run` | 加上 `--ignore-scripts` |
| `npm pack --dry-run` | npm 11 起加上 `--ignore-scripts`。npm 10 加了还是会跑 `prepare` |
| `yarn --version`、`dotnet --version` | 换到别的文件夹再问 |
| `pnpm list` | 加上 `--ignore-pnpmfile` |
| `prettier --check .` | 加上 `--no-config`，但这样就不用项目的格式设置了 |
| 在别人给的文件夹里打 `git status`、`git diff` | 先 `git clone --no-local <文件夹> <新文件夹>`，在新的那份里看 |
| 其他 | 先打开 `scan` 指出的文件，看清楚再说 |

## 要注意的地方

- **没有触发不等于保证安全。** 只表示我们试过的放法都没成功。
- **`cmd.exe` 比较特别。** 文件夹里有 `npm.cmd` 的话，打 `npm` 就会运行它，其他命令也一样。PowerShell 和 bash 实测不会。
- **自己 clone 的比较安全，但有例外。** 自己 clone 的项目不会带来作者的 `.git/config`。不过子文件夹里可以藏一个仓库，进到那里打 `git status` 就会执行它指定的程序。设了 `git config --global safe.bareRepository explicit`，git 就会拒绝。
- **`scan` 只读最上层文件夹。** 不会往下查子文件夹或 workspace。
- **平台。** 全部结果都在 Windows x64 上实测。npm 和 yarn 的部分另外在 Debian Linux x64 虚拟机里重测过。macOS 还没有测。

## 接进别的程序

`src/scan.mjs` 的 `scanFiles` 不一定要读硬盘，可以把文件直接交给它，例如一个 Git 提交里的文件。拿新旧两个提交各查一次，就知道这次改动让哪些命令多执行了代码。

## 怎样核对

[cases.mjs](../lab/looks/cases.mjs) 给每条结论准备了一个小文件夹，也包括看起来很像、但不该触发的。`npm test` 检查 `scan` 怎么说，[live.test.mjs](../lab/looks/live.test.mjs) 再用真工具在同一个文件夹里打这条命令，两边必须一致。

```sh
npm ci --prefix lab/looks --ignore-scripts --no-audit --no-fund
npm run test:live
```

第一条会下载固定版本的 pnpm、Yarn 4、Prettier 和 ESLint。git、.NET 和 Python 用你电脑上的，没装就跳过。项目自带 [yarn 1.22.22](../vendor/README.md)，这样没装 yarn 的人也能试第一题。
