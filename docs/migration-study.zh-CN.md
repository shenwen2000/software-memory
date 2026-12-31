# 出错版本存盘后，补丁还能保住几项设置？

[返回项目](../README.zh-CN.md) · [现场复跑](../lab/migrations/mom/README.md) · [51 条问题记录](../lab/migrations/screen.md)

**直接升级，四项都在。先让出错的中间版本保存一次，再升级，只剩一项。** 两条路径用的是同一份原始文件、同一份补丁，每次都能解析成功。

## 先看文件

在 [momhq/mom #58](https://github.com/momhq/mom/issues/58) 的实验里，我们让旧版 Go 配置包用自己的 `Save` 写出合成设置。语言设为 `pt`、模式为 `concise`、自动化偏好为 `balanced`，知识库过期时间为 `21d`。旧版必须先能正确读回四项。

| 输入文件经历的步骤 | 最后读取 | 保留 | 发生了什么 |
| --- | --- | --- | --- |
| [v0.5.0 原件](../lab/migrations/mom/recordings/win32-x64/direct/.inputs/v050.yaml) | v0.7.0 | 1/4 | 三项偏好读成空值，过期时间保留 |
| 同一份原件 | [修复提交](https://github.com/momhq/mom/commit/574f5ea134d01509d383aef0e3c69a9edb1bd8da) | 4/4 | 补丁能读取旧字段 |
| [v0.7.0 读完再保存](../lab/migrations/mom/recordings/win32-x64/recovery/.inputs/v050-v070.yaml) | 同一补丁 | 1/4 | 三项原值已经从文件中消失 |
| [v0.6.0 原件](../lab/migrations/mom/recordings/win32-x64/direct/.inputs/v060.yaml) | v0.7.0 或补丁，分别运行 | 4/4 | 两条路径均通过 |

issue 里提到的版本边界与实际文件有出入。我们跑过的 v0.5.0 写的是 `owner`，v0.6.0 已经写 `user`。直接使用 v0.6.0 构造旧输入会错过这个问题。

第三行模拟[升级命令中的读取和保存](https://github.com/momhq/mom/blob/52e7440bc739a9602ebae25b248d8e4d7b9a62ee/cli/internal/cmd/upgrade.go)。补丁接手改写后的文件仍读不到三项偏好。让补丁从原始备份读取，四项都在。由补丁直接完成迁移并再保存一次，四项也都在。这里的“重建”具体指使用原始备份。工具只检查给定的数据，不会帮用户恢复被覆盖的文件。

## 本地复核

第一条命令读取离线演示，第二条导出中文报告。后两条是真实的检查命令，分别预期退出 0 和 1。将 `win32-x64` 换成 `linux-x64` 可以复核另一套记录。

```sh
node memory.mjs demo migration
node memory.mjs demo migration --format html --out settings.html
node memory.mjs verify lab/migrations/mom/recordings/win32-x64/direct/v050-to-fix --expect preserved --require-repeat --min-rounds 3
node memory.mjs history lab/migrations/mom/recordings/win32-x64/recovery --require-repeat --min-rounds 3
```

在 Windows x64 和不联网的 Debian Linux x64 虚拟机中各跑三轮。Go 1.26.12，yaml.v3 3.0.1，禁用 cgo。Linux 二进制文件在 Windows 交叉编译后进入虚拟机执行。每个平台有 63 份记录和 4 份 YAML，其中包括复用的基线。去掉运行环境标签，两边结果一致。实验只跑了固定版本的配置包，未运行完整应用或整套升级命令。

## 为什么保留普通测试

v0.7.0 的 [9 项配置测试](https://github.com/momhq/mom/blob/52e7440bc739a9602ebae25b248d8e4d7b9a62ee/cli/internal/config/config_test.go)在本地全部通过。其中的迁移测试手写了 `user` 字段。把三份实际文件交给[普通 Go 测试](../lab/migrations/mom/contract_test.go.txt)，六个子测试有三个失败，也能定位同样的损失。关键在于是否测到了用户经历过的文件变化。没有证据表明当时上游的完整 CI 全绿。

## 其他仓库和下一步

[wmux #981](https://github.com/openwong2kim/wmux/pull/982) 的旧版主题模块重载后保留 0/3 个自定义颜色，修复后保留 3/3。[Canasta CLI #938](https://github.com/CanastaWiki/Canasta-CLI/pull/939) 的旧版迁移探测把无关目录也选进来，修复后只选声明过的 wiki。两项都在 Windows 上跑了三轮，输入由实验构造，不计入真实旧版文件的案例。

51 条公开问题中，选择了 30 个仓库各一条深入看。部分属于部署覆盖、数据库迁移、初始化顺序或预防性改动，无法当作 30 个已确认的发版缺陷。本轮只有一个项目使用了真实旧版写出的文件，尚无一项同时证实历史 CI 漏检。现阶段保留手工选定输入和现有测试。自动归档功能继续搁置，直到有足够的独立证据和维护者复用记录。
