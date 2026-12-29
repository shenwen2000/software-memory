# 在本地重新运行真实实验

[返回首页](../README.zh-CN.md) · [查看随附的逐轮结果](../examples/) · [English quick start](../README.md#optional-live-lab)

从 `software-memory` 目录执行以下命令。首次准备需要访问官方 npm registry。实验依赖与 CLI 分开安装。没有全局切换 npm 的操作。

```sh
npm ci --prefix lab --ignore-scripts --no-bin-links --no-audit --no-fund
node lab/replay.mjs --prepare
```

第一条安装三个固定版本的 npm 和 TypeScript 5.9.3，第二条为合成项目预取 Rollup 4.34.8 及所需的两个平台包。npm CLI 尝试运行子安装命令时传递 `--ignore-scripts`。预取和回放都只在新建的实验目录里执行。不要把不可信代码或真实用户文件放进这里。

## npm 和 Rollup

```sh
node lab/replay.mjs --rounds 3 --out lab/.runs/my-npm
node memory.mjs verify lab/.runs/my-npm/npm-11.9.0 --min-rounds 3
node memory.mjs history lab/.runs/my-npm --min-rounds 3 --format html --out my-npm.html
```

`--out` 应指定一个不存在的新目录。默认一轮，最多 10 轮。采集命令返回 0 表示完成记录。故障是否存在由 `verify` 和 `history` 判断。上述整组历史检查预期退出 1，因为包含已知有问题的候选版本。

在 Windows x64 上，生成端传递 `--os=linux --cpu=x64 --libc=glibc`，消费端运行真正的 Windows Rollup。实验脚本也提供 Linux x64 glibc 下反向选择 Windows 包的分支，本次未在 Linux 机器上验证。其他系统仍能读取已有记录。不同主机上的结果单独保留。

1. 旧版 11.2.0 安装一次，将根锁改名留在临时目录内，保留依赖目录再安装，产生缺项的锁文件。用空目录消费它，并确认出现预期的本机包缺失。
2. 同版对照由 11.3.0 或 11.9.0 自行安装并重建锁文件。
3. 每条恢复路径重新用旧版准备一份带故障的现场，核对根锁缺少本机包且仅有一条平台记录。原地恢复保留根锁，重建路径只移走根锁。
4. 候选 npm 完成安装后，确认 `package.json` 没有变化。把它和生成的根锁复制到新目录，用同一候选版本执行 `npm ci`，随后运行 `rollup --version`。核对版本输出、进程状态和本机包条目。
5. 每轮在两个候选版本间共享同一个旧版对照，下一轮切换候选顺序。除显式 `--prepare` 外，npm 子进程使用 `--offline`。缓存不足、外部包无效和异常退出会中止采集或产生待确认记录。

这是一份专用实验，不会安装指定目录里其他项目的依赖。Windows 实测与 [npm/cli #7961](https://github.com/npm/cli/issues/7961) 相关。比较发布版无法把版本间的所有差异归因到[某一份补丁](https://github.com/npm/cli/pull/8184)。

## TypeScript

```sh
node lab/typescript.mjs --rounds 3 --out lab/.runs/my-ts
node memory.mjs verify lab/.runs/my-ts --min-rounds 3
```

参照 [TypeScript #30602](https://github.com/microsoft/TypeScript/issues/30602)。每次用固定版本 5.9.3 新建一个只打印 `hello` 的本地工程。常规路径保留增量信息并移走产物目录，验证再次构建是否产生可执行入口。`clean` 从空目录起步。`rebuild` 执行 `tsc --build --force`。`before` 和 `upgrade` 使用同一版本，刻意展示手动处理与普通重试的区别。预期退出 1，报告中会标明仅重建有效。

[原生测试](typescript.check.mjs)通过 [Node 报告器](../capture.mjs)记录两个检查。这个案例能独立使用项目测试框架。验证器本身既不调用编译器，也不解析可执行命令。

## 本次验证边界

随仓库提供的 JSON 来自 Windows x64、Node.js 24.14.0，每条路径三轮。另用 Node.js 22.17.0 从独立缓存准备并各执行一轮，判断相同。没有运行用户生产项目、网络服务、外部 PR 代码或 CI 任务。
