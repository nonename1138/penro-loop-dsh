# 个人版：选包、验收、退出

## 先核对包和宿主
- 本增强版来自 [个人版 f9bea15](https://github.com/nonename1138/penro-loop-dsh/commit/f9bea15)，有选择地借鉴 [上游 9cff6bd](https://github.com/muzhi-xie/penro-loop/commit/9cff6bd)。两者都叫 `penro-loop`，不要在同一 profile 叠装。
- 早期评测测的是个人版 `1.1.0-dsh.4`，不是这次候选包的现测数据。不要按 GitHub About 旧文字或 npm 同名包判断所安装的版本。
- 交付包版本为 `1.2.1-dsh.2-candidate.1`，是本地兼容候选版，非原 fork 正式发布。目标宿主为 DSH `0.4.1-alpha.2`，保留原有 `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-rc.1` 准入范围。拒绝安装时请核对 `engines.dsh` 与实际宿主版本。

## 安装和一分钟冒烟
1. 退出正在写入的会话，等待待同步操作结束，停用旧插件并关闭所有相关宿主进程。备份原插件、完整应用会话数据以及 Penro 存储目录；如自定义过路径，备份实际位置。包含原文与工具输出的备份不要上传。
2. 在 DSH「插件 → 添加插件 → 安装第三方插件」中填入 `penro-loop-1.2.1-dsh.2-candidate.1.tar.gz` 的完整绝对路径。保留被引用的安装包，无需解压。按提示重载后，在已安装列表核对 `penro-loop` 的版本和启用状态。
3. 在临时新会话验证 `/penro status`，以及 `/penro freeze`、`/penro unfreeze`。建议先仅用无隐私样例验证 find、replace、当前问题保留和 recover 原文，再继续原会话。冻结只暂停 Penro 的新动作，不还原已提交摘要。
4. **Pi 与 DSH 是不同入口。** Pi 选择已解压个人版的本地包路径；DSH 使用本地插件安装。不要用上游 npm 命令代替个人版安装。源码开发需要安装锁定依赖并编译，离线发布包运行不应再下载分词器。

## 开发者如何验同一份交付物
在源码 checkout 内用 Node.js 24、npm，以及系统 tar：
```sh
npm ci --ignore-scripts
npm run build
npm run typecheck
npm test
npm run verify:paper
npm run verify:latest
node scripts/verify-package-contract.mjs
```
最后一条用已构建产物以离线模式执行 npm pack，把产物解压到临时目录，在该目录验证声明的入口、依赖可解析性、本地真实分词，以及 SPI 折叠后保留最新请求并能取回原文。不会安装到当前 DSH。若要验证**实际交付**的离线包，解压后从源码目录运行 `node scripts/verify-package-contract.mjs --package-dir "/实际解压目录/package"`（这里的 package 可替换成实际文件夹名）。只对可信的本项目构建物运行脚本。这个检查不等于 Windows Desktop UI、实网模型费用、缓存效果或全部目标宿主已经测过。

## 安全退出不是把旧程序指向新档案
- 临时停止整理优先用冻结；禁用插件也不会从宿主日志中撤回已经提交的摘要。
- 完整回退：停写并关闭宿主。将升级后的档案另存，不要覆盖。用旧插件配套恢复升级前备份的**同一时间点**宿主会话与 Penro 档案。回退到该快照不包含升级后的工作。
- 仅当需要向旧格式导出一个受支持的简单会话时，可使用源码或离线包中的 `scripts/export-v1-session.mjs`。停止所有写者，并先在备份副本上运行：
```sh
node scripts/export-v1-session.mjs --dry-run "/backup/session" "/new/unused-directory"
```
  通过后去掉 `--dry-run`，用**同一尚不存在的目标目录**重跑。不会覆盖源目录。此工具仅处理受支持的普通档案，不承诺迁移 DSH 的完整 profile；fork、路径绑定引用、非空 tool-out/catalog 或未知 sidecar 等会拒绝降级。**拒绝时保留完整备份，用当前读者查证，不要删 sidecar 让检查强行通过。**

## 1.2.0 已知限制
金额面板的跨模型历史估价目前不能作为账单；核对实际服务商记录。缓存率需结合已明确报告缓存字段的回执覆盖及分母解释。此版沿用冻结预览 1.1.0-dsh.7 的已验证逻辑，并不含该金额问题的新修复。
