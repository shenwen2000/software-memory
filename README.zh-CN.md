# Software Memory

**你只是想看看，却可能已经跑了别人的代码。**

`npm ls`、`git status`、`yarn --version`、`npm install --dry-run`，听起来都只是看看。其中有几条，会执行你当前文件夹里的代码。先猜，再在自己的电脑上亲眼看到。

```sh
node memory.mjs quiz --lang zh
```

需要 Node.js 22.13 以上，不用安装别的东西。8 条命令会在临时文件夹里真跑，不联网，跑完就删。放进去的只有[几行打招呼的代码](src/quiz.mjs)，它只看用户名，数一数环境变量的名字。

再查一个你平时用的文件夹。这一步只读文件，不执行任何东西。

```sh
node memory.mjs scan ../你的项目 --lang zh
```

```text
  你的项目

  在这个文件夹里打下面的命令，会执行它自己的代码：

  npm install --dry-run
      prepare   husky   package.json:6
      只想看的话：加上 --ignore-scripts

  yarn --version   以及所有 yarn 命令
      .yarn/releases/yarn-4.6.0.cjs   .yarnrc.yml:3
      只想看的话：换到别的文件夹再问版本号
```

很多正常项目都这样，查出来不代表它有恶意。`scan` 只认得实测过的写法，没查出来也不等于安全。查完退出 0，有文件读不了退出 2。想把结果交给别的工具，加 `--format json`。

[实测了哪些命令、怎样才能真的只看](docs/looks.md)会剧透答案，建议先玩。

**v0.2.0 预览版** · [English](README.md) · [检查升级](#检查升级) · [贡献指南](CONTRIBUTING.md) · [MIT 许可证](LICENSE)

## 检查升级

**出问题的版本已经把设置存盘了，下一版还能救回来吗？**

在 [momhq/mom #58 的复现](docs/migration-study.zh-CN.md)中，同一个补丁直接读 v0.5.0 写出的文件，保留了 **4/4** 项设置。先让 v0.7.0 打开并保存一次，再交给补丁，就只剩 **1/4**。两次读取都没有报错。

Software Memory 让维护者用已有测试对比不同升级路径。它分别判断旧项目能否恢复、原来正常的行为有没有退化，以及从新版开始重走是否还会复发。CLI 只用 Node.js 内置模块，无需模型、账户、GitHub App 或后台服务。

[配置迁移实测](docs/migration-study.zh-CN.md) · [缓存实测](docs/repository-pilot.md) · [接入自己的测试](docs/capture.md)

### 先跑一次

解压后可以直接打开[配置迁移报告](migration-report.html)和[锁文件与构建报告](recovery-report.html)。选择一条路径，切换“检查结果”和“运行记录”就能看逐项依据。无需联网。

使用 Node.js 22.13+，进入本版本源码目录或解压后的目录。下面两条命令读取本地记录，第二条会新建一份可用浏览器打开的中文报告。

```sh
node memory.mjs demo migration
node memory.mjs demo migration --format html --out settings.html
```

这组配置由真实的 Go 配置包写出，设置值是为实验选的。用相同文件做[普通 Go 测试](lab/migrations/mom/contract_test.go.txt)也能抓到同样的错误。[筛选记录](lab/migrations/README.md)另列了两项使用构造输入的检查。

下面是锁文件和增量构建的例子。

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

### 记录里发生了什么

每组执行三轮。安装退出码与最终能否启动分别记录。下面三行来自两个公开案例，同一轮 npm 对照共享一次旧版复现结果。

| 案例 | 原始现场 | 新项目 | 保留旧现场 | 重建 | 结论 |
| --- | --- | --- | --- | --- | --- |
| npm 11.2.0 → 11.3.0 | 缺 Windows 包 | 能启动 | 仍缺包 | 仍缺包 | 未恢复 |
| npm 11.2.0 → 11.9.0 | 缺 Windows 包 | 能启动 | 能启动 | 能启动 | 样本已恢复 |
| TypeScript 5.9.3 同版 | 缺入口文件 | 可运行 | 仍缺入口 | 强制构建后可用 | 只有手工恢复有效 |

npm 现场基于 [npm/cli #7961](https://github.com/npm/cli/issues/7961)。把 Rollup 4.34.8 的依赖安装在 Windows x64 主机上，以 npm 参数选择 Linux x64 平台包，在干净的 Windows 目录消费锁文件并运行 `rollup --version`。三轮记录中 `npm ci` 均成功。另有一项对照检查原始 `package.json` 是否逐字节保留。

[TypeScript #30602](https://github.com/microsoft/TypeScript/issues/30602) 是同一版本的对照。保留构建缓存，移走编译产物。常规构建退出 0，入口仍然缺失。重建路径额外传入 `--force`。它使用标准 `node:test` 采集，另行检查源文件是否保持不变。

这两例是已知故障的事后复现。结论限定于所列操作、环境和已检查的数据。不能推断其他版本、所有平台或未检查数据的恢复情况。

### 真实仓库试跑

我们用 ESLint、Stylelint 和 Prettier 的实际 CLI，分别跑修复提交的前后两个版本，再对照 npm 发布包。每次都问两个问题。旧项目直接升级能恢复吗？新版从零经历同样的操作，还会出错吗？

```sh
npm run test:records
node memory.mjs verify lab/recordings/linux-x64/cache/prettier-version-control --min-rounds 3 --require-repeat
```

第一条检查已保存的证据，并对有两套记录的实验比较 Windows 和 Linux。第二条预期退出 **1**。从 3.8.4 升到 3.8.5 时旧项目恢复了，从 3.8.5 开始重走却仍然漏掉文件。所有 Prettier 命令都退出 0。详见[中文结果](docs/repository-pilot.md)和[复跑步骤](lab/upstream/README.md)。

我们还固定了 Stylelint 17.12.0，单独换掉 `file-entry-cache`。新版从零开始时不再漏报。已有缓存依旧漏报，清理实验缓存后才恢复。详见[只换依赖的实测](docs/repository-pilot.md#只换依赖会怎样)。

### 一次导入整组结果

[入门目录](fixtures/prettier-sequence/)直接取自上面的第一轮 Linux 实验。两条命令都预期返回 1。第一条比较并归档这次实验，第二条读取归档生成报告。

```sh
node memory.mjs compare fixtures/prettier-sequence --from 3.8.4 --to 3.8.5 --require-repeat --save .local/first-case --format summary
node memory.mjs verify .local/first-case --format html --out check.html
```

打开 `check.html` 就能查看检查项和运行证据。输入文件和保存目录的格式见[整组导入](docs/capture.md#整组导入)。再次执行时选用新目录和新报告文件名。

### 命令和退出码

| 命令 | 用途 |
| --- | --- |
| `compare <目录> --from <旧版> --to <新版>` | 一次读取整组原始报告。可加 `--save <新目录>` 保存成 `verify` 可复查的记录 |
| `capture <目录> <路径> --input <原始结果> --version <版本>` | 读取指定的 JSON 或用 `-` 从标准输入读取。保留所需字段，写入新记录 |
| `verify <目录>` | 核对一组配对记录。可加 `--min-rounds 3` 要求至少三轮 |
| `history <父目录>` | 逐个核对子目录，输出汇总。仅扫描一级非隐藏目录 |
| `demo [migration]` | 读取内置样本，包括已知反例。不会在本机重跑这些项目 |

`compare`、`verify`、`history` 和 `demo` 支持 `--format summary|text|json|markdown|html`。演示默认展示摘要，其他命令默认展示完整文本。HTML 预设中文，加 `--lang en` 可导出英文界面。`--out` 只新建文件，不能覆盖已存在的文件。请把报告放在证据目录外。

| 退出码 | 含义 |
| --- | --- |
| 0 | 指定目标的所有必测路径均通过 |
| 1 | 仍能复现、候选版本仍有问题，或原本通过的行为出现回归 |
| 2 | 待确认、参数错误、记录缺失、失败类型变化或环境不可比 |

默认 `--expect recovery` 要有旧版失败记录才能证明恢复。检查原本正常的设置时，用 `--expect preserved` 要求旧版和新版所有检查都通过。只要提供 `repeat`，新版重走的结果就参与判断。加 `--require-repeat` 可以防止缺少这组数据时误判为通过。

如果担心某项测试从所有报告中一起消失，可用 `--require-check "rollup --version"` 指定完整测试名。多项测试各传一次。重新核对已保存的记录时，需要再次传入这些参数。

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
