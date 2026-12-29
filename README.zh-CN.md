# Software Memory

**一个修复能让已经出错的项目恢复吗？** 在原有测试里核对三个现场。旧版先重现故障，新版从空目录验证正常，最后让新版直接接手出现过故障的目录。可再加一次重建，区分自动恢复和手工处理。

面向包管理器、构建工具和 CLI 维护者的本地验证原型。CLI 使用 Node.js 内置模块。无需模型、账户、GitHub App 或后台服务。

**v0.1.0 预览版** · [在本地打开中文报告](recovery-report.html) · [复现实验](lab/README.md) · [接入自己的测试](docs/capture.md) · [English](README.md) · [MIT 许可证](LICENSE)

## 先跑一次

使用 Node.js 22.13+。首次下载仓库需要联网。

```sh
git clone https://github.com/shenwen2000/software-memory.git
cd software-memory
```

下列命令只读取随项目提供的记录，不联网、不重新安装包、不修改业务仓库。

```sh
node memory.mjs demo
node memory.mjs verify examples/npm-11.9.0 --min-rounds 3
node memory.mjs verify examples/npm-11.3.0 --format markdown
node memory.mjs history examples --format json
```

前两条退出 0，后两条退出 1。后两条包含预期能发现的故障。`demo` 适合体验，发布核对应使用 `verify` 或 `history`。

要看能展开逐轮指标的报告，用浏览器打开 `recovery-report.html`。也可以把本地记录导出为一个新文件。

```sh
node memory.mjs demo --format html --out my-report.html
```

## 记录里发生了什么

每组执行三轮。安装退出码与最终能否启动分别记录。下面三行来自两个公开案例，同一轮 npm 对照共享一次旧版复现结果。

| 案例 | 原始现场 | 新项目 | 保留旧现场 | 重建 | 结论 |
| --- | --- | --- | --- | --- | --- |
| npm 11.2.0 → 11.3.0 | 缺 Windows 包 | 能启动 | 仍缺包 | 仍缺包 | 未恢复 |
| npm 11.2.0 → 11.9.0 | 缺 Windows 包 | 能启动 | 能启动 | 能启动 | 样本已恢复 |
| TypeScript 5.9.3 同版 | 缺入口文件 | 可运行 | 仍缺入口 | 强制构建后可用 | 只有手工恢复有效 |

npm 现场基于 [npm/cli #7961](https://github.com/npm/cli/issues/7961)。把 Rollup 4.34.8 的依赖安装在 Windows x64 主机上，以 npm 参数选择 Linux x64 平台包，在干净的 Windows 目录消费锁文件并运行 `rollup --version`。三轮记录中 `npm ci` 均成功。另有一项对照检查原始 `package.json` 是否逐字节保留。

[TypeScript #30602](https://github.com/microsoft/TypeScript/issues/30602) 是同一版本的对照。保留构建缓存，移走编译产物。常规构建退出 0，入口仍然缺失。重建路径额外传入 `--force`。它使用标准 `node:test` 采集，另行检查源文件是否保持不变。

这两例是已知故障的事后复现。结论限定于所列操作、环境和已检查的数据。不能推断其他版本、所有平台或未检查数据的恢复情况。

## 命令和退出码

| 命令 | 用途 |
| --- | --- |
| `capture <目录> <路径> --input <原始结果> --version <版本>` | 读取指定的 JSON 或用 `-` 从标准输入读取。保留所需字段，写入新记录 |
| `verify <目录>` | 核对一组配对记录。可加 `--min-rounds 3` 要求至少三轮 |
| `history <父目录>` | 逐个核对子目录，输出汇总。仅扫描一级非隐藏目录 |
| `demo` | 读取内置样本，包括已知反例。不会在本机重跑这些项目 |

`verify`、`history` 和 `demo` 支持 `--format text|json|markdown|html`。默认输出到标准输出。`--out` 只新建文件，不能覆盖已存在的文件。请把报告放在证据目录外。

| 退出码 | 含义 |
| --- | --- |
| 0 | 至少一个目标断言在原始现场失败，此后所有必测路径通过，原本通过的检查也保持通过 |
| 1 | 仍能复现、候选版本仍有问题，或原本通过的行为出现回归 |
| 2 | 待确认、参数错误、记录缺失、失败类型变化或环境不可比 |

同一批次中，已确认问题优先于待确认。具体每项结论保留在 JSON 和 HTML 中。演示模式预置了失败案例，演示命令执行成功时退出 0。

## 参与开发

```sh
npm test
```

不需要 `npm install`。单元测试与端到端测试只使用本地临时目录。运行真实实验时才需要单独准备 [lab](lab/README.md)。

最想看到的是另一位维护者拿自己项目里遇到的问题来试。可以按[贡献指南](CONTRIBUTING.md)分享最小复现、普通测试已经能发现什么，以及接入花了几分钟。请先去掉项目中的机密数据和本机路径。

- `src/evidence.mjs` 处理文件、校验和追加记录。记录是数据，不包含可执行检查。
- `src/evaluate.mjs` 负责配对与判断，`src/render.mjs` 和 `src/html.mjs` 生成报告。
- `capture.mjs` 是原生 Node 测试报告器，保留测试名，摘要化简单断言的失败信息。
- `examples/` 保存本机实测结果，`lab/` 保存产生结果的可选实验。请勿把用户真实缓存或工作目录放进示例。

第一版依赖维护者准备和确认测试现场。不会自动执行 issue 内容、修改项目、选择修复方案、发送评论或验证 Git 历史。元数据和文件内容可被手工修改，不能用作不可篡改证明。
