# 修复能接手旧缓存吗？

[回到项目](../README.zh-CN.md) · [逐轮记录](../lab/recordings/) · [复现指南](../lab/upstream/README.md)

**维护者在发版前要分开验证两件事。已经遇到问题的项目能否原地恢复？从新版开始使用的人还会不会碰到同一个问题？** Prettier 的两次对照给出了相反的答案。

| Prettier 对照 | 旧项目直接升级 | 新版从头经历同样操作 | 对发版的意义 |
| --- | --- | --- | --- |
| [#18029 修复提交](https://github.com/prettier/prettier/pull/18029)，两边均为 `3.9.0-dev` | 文件仍未格式化 | 正常格式化 | 补丁保护了后续使用，已经出错的缓存仍要单独验证 |
| 发布包 3.8.4 → 3.8.5，两版都早于修复 | 文件恢复格式化 | 再次漏掉文件 | 单靠升级成功会高估修复效果 |
| 发布包 3.8.5 → 3.9.0、3.9.1、3.10.3，分别比较 | 正常格式化 | 正常格式化 | 这三个具体版本都通过了普通编辑场景 |

## 实际发生了什么

以 [Prettier #18016](https://github.com/prettier/prettier/issues/18016) 为例，项目有两个已经格式化的 JS 文件。先开启缓存运行一次。把 `b.js` 放进忽略列表，改动内容，再运行一次。最后从忽略列表移除 `b.js`。

这时应该把 `const b=  2000;` 写回成 `const b = 2000;`。我们核对文件的实际字节，同时确认 `a.js` 和忽略文件保持预期内容。**不管有没有写回，命令都可能退出 0。** 旧版不带缓存时能正确写回，带着已经出错的缓存才会漏掉。

主实验沿用报告中的 `--cache-strategy metadata`，普通写入让字节数和修改时间都变化。[官方文档](https://prettier.io/docs/cli#--cache)把版本号列为缓存键之一。3.8.4 → 3.8.5 是特意加入的对照，说明仅换版本就可能让旧现场恢复。不能据此断言某一个补丁造成了两个发布包之间的全部差异。

### 为什么另外看 3.9.1？

3.9.0 的显式清理逻辑在 [#19483](https://github.com/prettier/prettier/pull/19483/files) 中移除，同时缓存依赖也变了。实际发布包在普通编辑下仍能通过。检查代码里有没有某一行，无法替代行为验证。

我们另做了一次边界探测，故意让修改前后字节数和时间戳都相同。3.10.3 在 `metadata` 下漏掉改动，跳过忽略步骤也一样。改用默认的 `content`，这次能识别改动。这个探测每个平台只跑一轮，单独保存在 `.controls/` 中，不计入普通编辑的三轮判断。它不能证明 3.10.3 在日常编辑中复发。

## 如何读对照

| 步骤 | 实际操作 | 需要排除的误判 |
| --- | --- | --- |
| 旧版基线 | 旧版无缓存能通过，预热并触发问题后失败 | 输入本身就无效，或问题根本没复现 |
| 全新 | 新版直接读取最终输入，没有旧缓存 | 新版本身就处理不了这个输入 |
| 原地升级 | 在旧版刚刚出错的同一路径执行新版 | 移动目录导致按路径索引的缓存失效 |
| 重建 | 恢复出错后的文件、时间戳和缓存，再只删除结果缓存 | 上一步已经修改过现场 |
| 新版重走 | 用新版从头预热，执行同样的修改和检查 | 仅仅换了版本就使旧缓存失效 |

ESLint 先允许行内注释屏蔽 `no-console`，再加 `--no-inline-config`。成功的判据是第 2 行确实报告了 `no-console`，退出 1。Stylelint 保持样式表不变，删除引用文件中的 `--brand` 定义，预期出现该变量对应的 `no-unknown-custom-properties`，退出 2。参数错误或解析失败会使实验待确认。

三个上游 PR 都有相应的[普通回归测试](../lab/upstream/README.md#what-is-measured)。这次增加的是跨版本保留旧现场、独立重走和发布包对照。普通集成测试也能做到这些事情。

## 在自己的机器上复核

只读已经保存的记录，不下载依赖。

```sh
node --test lab/recordings.test.mjs
node lab/upstream/report.mjs lab/recordings/win32-x64/cache --min-rounds 3
node lab/upstream/report.mjs lab/recordings/linux-x64/cache --min-rounds 3
node memory.mjs verify lab/recordings/linux-x64/cache/prettier-version-control --min-rounds 3 --require-repeat
```

第一条核对两套记录是否一致，预期退出 0。其余三条命令都包含反例，退出 1。最后一条会列出旧现场已恢复 `recovered`、新版重走复发 `recurred`。两者合并后的结论是复发。缺少重走记录时，`--require-repeat` 会阻止通过。

只想复跑发布包时，可以跳过 Git 下载。以下步骤会下载、执行第三方代码，请在无密钥的临时环境里运行，使用 Node.js 24.16.0 和 npm。每次指定一个尚不存在的输出目录。

```sh
node lab/upstream/prepare.mjs lab/.runs/releases --mode release
node lab/upstream/replay.mjs --store lab/.runs/releases --only prettier --mode release --out lab/.runs/prettier
node lab/upstream/report.mjs lab/.runs/prettier --only prettier --mode release --save-repeat
```

最后一步先校验所有原始对照，再将 `.controls/` 中已有的 `candidateWarm` 结果写成标准 `repeat` 记录。它不会重跑程序或覆盖冲突记录。旧项目的四组记录本身只够判断恢复情况。请保留隐藏目录以便核对来源。

## 只换依赖会怎样

我们把 [cacheable #1648](https://github.com/jaredwray/cacheable/issues/1648) 描述的操作带到 Stylelint 17.12.0。先用缓存扫描两个合法 CSS 文件，再将 `b.css` 改成 `b {}`。只扫一次 `a.css`，最后重新检查两个文件。预期发现 `b.css` 第一行的 `block-no-empty`。对照组直接检查两个文件，省去中间那次局部扫描。

| 操作 | 旧依赖 11.1.3 | 新依赖 11.1.7 |
| --- | --- | --- |
| 普通编辑后全量检查 | 正确报告 | 新项目能正确报告 |
| 从头经历完整的局部扫描过程 | 漏报 | 正确报告 |
| 带着旧依赖已经漏报的缓存重试 | 已漏报 | 仍漏报 |
| 只删除实验生成的结果缓存后重试 | 未测 | 正确报告 |

固定 Stylelint 和其他依赖，只切换 `file-entry-cache`。本次单独使用了 `metadata` 和 `content` 两种策略，在 Windows 和 Linux 虚拟机各跑三轮，结果一致。预期的错误被准确报告时，Stylelint 退出 2。漏报时它退出 0。Software Memory 核对行为后，给这次升级返回 1。它能说明这个特定缓存需要额外处理，不能代表所有 Stylelint 17 安装。

```sh
node memory.mjs history lab/transfer/recordings/linux-x64 --require-repeat --min-rounds 3 --format summary
```

[原始记录与现场复跑](../lab/transfer/README.md)单独保存，和上面 Stylelint 18 的引用变量实验分开计算。

## 这些证据能说明多少

实验选择了已知问题，使用真实 CLI 和最小输入，在固定修复点及发布包上复现。一次比较重复三轮用于看结果是否稳定。三个项目不能代表生态中的缺陷比例，也没有测出额外发现了多少未知问题。这里没有运行上游全部测试或代表上游发表意见。

对外可以说明“在 ESLint、Stylelint、Prettier 的真实代码上进行了独立实验”。是否有另一位维护者在自己的发布中复用，仍然需要单独记录。
