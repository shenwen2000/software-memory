# 接入已有测试

[返回首页](../README.zh-CN.md) · [English](capture.en.md) · [Node.js 测试报告器](https://nodejs.org/api/test.html#test-reporters)

## 整组导入

把原始测试结果放进同一个新目录，至少包括 `before.json`、`clean.json` 和 `upgrade.json`。有重建操作时加 `rebuild.json`，有新版重走时加 `repeat.json`。每份文件用下文的[原始报告格式](#其他语言与测试框架)。已经包含 `lane` 和嵌套 `report` 的归档使用 `verify` 复查。

```powershell
node memory.mjs compare fixtures/prettier-sequence --from 3.8.4 --to 3.8.5 --require-repeat --format summary
```

这个样本取自 [Prettier 发布包对照](../lab/recordings/linux-x64/cache/prettier-version-control/)的 Linux 第一轮。新版仍会复发，所以返回 1。换成自己的目录和版本即可使用。加 `--save <新案例目录>` 可同时保存供 `verify` 复查的记录。即使判断为有问题，也会留下证据。

第二轮使用 `before.2.json`、`clean.2.json` 等文件名，每条路径都要补齐。无编号和 `.1.json` 都表示第一轮。重复路径、其他 JSON 文件名、链接、运行环境变化、轮次缺失和不稳定的断言都会阻止通过。导出的报告放在输入目录外。

## 一次可直接照做的练习

`fixtures/native-check.mjs` 是专门用来检验采集链路的小样例。它没有业务依赖。以下命令在 `software-memory` 下的 PowerShell 中运行。选择一个未使用过的目录名。

```powershell
$demo = '.local/walkthrough'
New-Item -ItemType Directory -Path $demo
$env:SAMPLE_STATE = 'broken'
node --test --test-reporter=./capture.mjs --test-reporter-destination=.local/walkthrough/old.json ./fixtures/native-check.mjs
node memory.mjs capture .local/walkthrough/case before --version v1 --input .local/walkthrough/old.json

$env:SAMPLE_STATE = 'healthy'
node --test --test-reporter=./capture.mjs --test-reporter-destination=.local/walkthrough/new.json ./fixtures/native-check.mjs
node memory.mjs capture .local/walkthrough/case clean --version v2 --input .local/walkthrough/new.json

$env:SAMPLE_STATE = 'broken'
node --test --test-reporter=./capture.mjs --test-reporter-destination=.local/walkthrough/existing.json ./fixtures/native-check.mjs
node memory.mjs capture .local/walkthrough/case upgrade --version v2 --from v1 --input .local/walkthrough/existing.json
Remove-Item Env:SAMPLE_STATE

node memory.mjs verify .local/walkthrough/case --format markdown
```

原生测试的退出码依次为 1、0、1。三次 `capture` 均应退出 0，最终 `verify` 返回 1。失败的原生测试也会产生有用的证据。在 CI 中分别保存测试进程和采集进程的退出状态，不要用一个管道的最后一条命令覆盖原来测试的失败。

## 接入自己的仓库

选择已获准运行的原生回归测试，先用正常测试命令在隔离目录复现问题。优先用已有的共享契约测试。AI 起草的新检查由人先审阅，采集器不提供从评论或报告执行代码的接口。

| 路径 | 使用哪份现场 | 标签 |
| --- | --- | --- |
| `before` | 复现旧版故障，或检查旧版能否读回自己写出的数据 | `--version v1` |
| `clean` | 新版在新工作目录完成相同业务任务 | `--version v2` |
| `upgrade` | 从旧版留下的另一份等价现场直接运行新版 | `--version v2 --from v1` |
| `rebuild` | 可选。再准备同一处问题，按维护文档执行恢复步骤 | `--version v2 --from v1` |
| `repeat` | 从头用候选版本重走原始操作，包括预热、编辑、保存或再次打开 | `--version v2` |

用同一个测试文件判断这几条路径。把准备现场的动作与目标断言分开。增加一条原本就通过的检查，确认用户需要保留的数据仍在。若只检查进程退出码，清空缓存或重置项目可能被误认为恢复。

在每个现场执行现有 Node 测试，并把报告器和输出位置改为对应的**绝对路径**。源文件路径包含空格时使用引号。不同现场切勿共享可变目录。用上表参数将每个结果导入同一案例目录。重复运行时为每一条路径都加上相同的 `--round 2`、`--round 3`，从 1 连续编号。用新目录开始新的版本比较。想验证原地重试与手工恢复时，可像 TypeScript 案例一样使用相同的版本号。

报告器在测试结束时为测试文件内容计算摘要。更换测试本身、Node 版本、系统或 CPU 架构都会阻止直接比较。它不会递归读取其他依赖，也不会确认部署版本、模拟输入或旧状态来自哪里。检查未执行、被跳过、阶段缺失或结果不稳定都会阻止通过。

### 先确定要验证什么

**故障恢复**用默认的 `--expect recovery`。旧版至少要稳定复现一个故障。`clean` 只说明最终输入在空目录里可用。要检查会不会复发，需要让新版重走引发故障的操作，把最后的观察结果存为 `repeat`，不带 `--from`。只要存在这一组，工具就会纳入判断。给发版检查加 `--require-repeat`，防止整组遗漏时通过。

```powershell
node memory.mjs capture .local/case repeat --version v2 --input .local/candidate-sequence.json
node memory.mjs verify .local/case --require-repeat --format json
```

**保留原有行为**用 `--expect preserved`。先确认旧版本写出文件后，自己可以正常读取每一项。把原件分别复制给新版本。中间版改写过的文件要单列，避免两次实验互相污染。

```powershell
node memory.mjs verify lab/migrations/mom/recordings/linux-x64/direct/v050-to-fix --expect preserved --require-repeat --min-rounds 3
node memory.mjs verify lab/recordings/linux-x64/cache/prettier-version-control --require-repeat --min-rounds 3 --format json
node memory.mjs verify examples/npm-11.9.0 --require-repeat
```

三条命令分别返回 0、1、2。JSON 中 `cases[].recovery` 表示常规路径的恢复或保留结果，`cases[].repeat` 表示新版重走，`exitCode` 是合并后的判断。第二条会同时看到 `recovered` 和 `recurred`。第三条缺少新版重走记录，只能标成待确认。

## 其他语言与测试框架

可以用现有项目脚本把已跑完的结果转成下列 JSON，再交给 `capture`。只需要测量值，无需安装自定义测试运行器。映射由维护者审阅，不能直接把任意非零退出当作目标断言失败。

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

- `source` 是稳定的检查身份，`runtime` 是本次环境标识。`tests` 中的名称在同一轮内必须唯一。它们应在各条路径保持一致。
- 在 `compare`、`verify` 和 `history` 中，用 `--require-check "can open saved document"` 指定完整测试名。多项测试各传一次。如果所有报告都缺少该测试，结果为待确认（退出码 2）。另有已确认的问题时仍返回 1。`--save` 只保存观察结果，每次核对都要重新指定必查项。
- `pass` 表示观察符合预期。`fail` 需要非空的 `signature`。只在失败特征相同时，才能判断旧错误仍然存在。
- `skip` 和 `error` 可以附上简短的 `reason`。比如缺服务、超时、未执行。`metrics` 是可选的数字或布尔诊断字段，不决定通过与否。
- Node 适配器只为可比较的简单 `ERR_ASSERTION` 生成摘要。异常、复杂对象和不同失败摘要保守地标成待确认。断言中特定于机器的路径或时间也可能导致不匹配。
- 记录目录中只放 `before.1.json`、`clean.1.json` 等归档文件。原始报告、导出的汇总和其他 JSON 放到另一个目录。单个文件上限 2 MiB，每个案例上限 16 MiB，最多 100 轮、500 份记录。

## 分享前

命令行读取本地数据，不需要 API 密钥。测试名、分组、项目版本、状态、手工填入的标签、失败标识、文件摘要与度量仍会被保存。不要把令牌、私有日志、真实用户数据、个人目录或机密内容放进名称与标签中。摘要无法保证机密信息不可推测。现有项目的原生测试依然具有当前进程的权限。
