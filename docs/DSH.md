# Penro Loop 桌面版使用说明

这是基于个人适配版的独立增强包，不是上游官方发行。精确包版本与支持的 DeepSeek Harness 预发布版本见包内 `package.json` 的 `version`、`engines.dsh`。完整步骤见[离线安装与退回](upgrade-zh.md)。界面和配置通信参考社区适配版，来源和改动见包内 NOTICE。

## 如何使用

1. 在输入框下方查看 Penro 状态。点击可展开本会话的节省量、缓存命中率和整理次数。首次收到模型用量前，暂时没有占用数据。
2. 打开会话面板中的 **Penro Loop**。概览显示用量和当前策略。记录列出最近的摘要、转存和回查。档案可按关键字、历史版本或转存文件查阅原文。诊断显示连接和运行状态。
3. 在 **设置 → Penro Loop** 调整默认策略、提醒参数、工具转存和可选价格。单独指定过策略的会话保留自己的选择。价格单位是每百万 Token 的美元数，依次为未缓存输入、缓存命中、输出。金额只是估算，未知模型未配置价格时不显示金额。缓存命中单价须大于零且不高于未缓存输入价。
4. 只想临时暂停时，在面板选择 **冻结**。这会暂停新提醒、转存和摘要，保留已有摘要和原生压缩。恢复时选择 **恢复运行**。

| 命令 | 作用 |
| --- | --- |
| `/penro status` | 查看本会话状态 |
| `/penro panel on` 或 `/penro panel off` | 展开或收起会话面板内容 |
| `/penro freeze` 或 `/penro unfreeze` | 暂停或恢复 |
| `/penro preset latest` | 使用默认策略 |
| `/penro preset paper-v1` | 使用论文冻结策略 |
| `/penro preset experimental` | 主动开启实验策略 |
| `/compact` | 使用 DSH 本身的手动压缩 |

## 什么情况下会整理

Penro 按实际用量、缓存成本、重读和预计后续工作计算整理是否划算。长工具输出达到条件时自动转存，保留预览。满足摘要条件时它会提示当前模型，由当前模型决定跳过或自行撰写摘要。没有额外的 Penro 摘要模型。DSH 仍掌管原生压缩、切换模型和溢出重试，这些操作可按宿主配置调用模型。

普通问答结束后，档案面板可直接检索本轮提问和回答。旧版会话重开时会补齐已完成的内容。摘要正在提交或消息身份无法核实时，插件会保留原有档案，避免把未提交的修改覆盖掉。

整理提醒只对当前步骤生效。DSH 保留原始事件，以便重放历史请求。回合结束或进入下一步前，插件使用 DSH 的单条消息替换功能，把旧提醒换成简短的 `<penro_deleted/>` 占位符。冻结期间也会清理旧提醒，摘要收据继续保留。

面板以最近一次输入量除以 Penro 决策用的输入预算来显示占用率。自动预算参考当前模型窗口和宿主压缩策略，因此它与旁边 DSH 显示的完整窗口占用率可能不同。手动指定的可用窗口只影响 Penro。已有会话按宿主历史恢复统计，重启后重新学习短期状态。分叉的已有请求费用归父会话。切换策略保留历史和用量，重新学习策略参数。

### 如何读缓存与价格

缓存命中率是**明确报告缓存用量的有效回执**中，命中 Token 数除以输入 Token 数；不是所有请求的平均百分比。例如，第一笔输入 500、命中 400，第二笔输入 500 但未报告缓存：面板显示 **80%（部分回执）**，用量明细为 **1 / 2** 次、分母 **500**。第二笔若明确报告零命中，则显示 **40%**，分母为 **1,000**。没有可用分母时显示“—”。没有任何有效用量回执的请求不在这些计数里。

已知模型可带宿主前缀、日期快照和末尾窗口标签，例如 `provider/deepseek-v4-flash[128k]`；这只帮助识别参考价卡，不从名称猜测可用窗口，也不代表实时价格。显式单价和有效宿主报价仍优先。默认 `latest` 的 λ 仍为 1；高保守度可显式配置，`lightModel` 为预设组合，不会因为模型名含有“flash”而自动生效。

## 查原文与退出

打开 **会话面板 → Penro Loop → 档案**，点开一个摘要，再选 **原始来源** 下的某条记录。长内容可以翻页。面板查阅不会向会话发送消息。模型也能用 `penro_context` 的 `find` 查当前组，`recover` 按组 ID 取回原始消息，`read` 按转存文件名读全文。长结果按返回的 offset 继续。`replace` 需单独执行，保留最近的用户请求、宿主指令和记忆上下文。空值代表从当前视图移除旧内容。历史仍保存在本机。

默认本地档案位于 `DSH_HOME/penro-loop/ebea307/<会话 ID>`。不要把这里的原文、日志和备份分享给他人。Windows 权限继承自父目录。分叉依据会话已继承的事件重建，只复制来源和内容可核实的转存文件。缺少原文件或校验记录时，旧文件名保留，不能拿别的文件代替。没有自动清理或永久删除操作。

停用前建议等面板不再显示等待同步。在插件管理中停用或移除 Penro Loop 即可。已提交的摘要继续生效，DSH 日志和本地档案保留。重新启用同一版本后可继续回查。

## 安装与验证

升级前请先停写，备份会话、配置及 Penro 档案。将交付的 `.tar.gz` 放在长期保留的位置，在 DSH「插件 → 添加插件 → 安装第三方插件」中填入完整绝对路径，无需解压。相同包名的其他分支应先核对来源和档案位置，避免混装。

开发验证使用 Node.js 22.18 以上版本和 Python 3.10 以上版本。源码目录中执行 `npm ci --ignore-scripts`、`npm run build`、`npm run typecheck`、`npm test`、`npm run verify:paper` 和 `npm run verify:latest`。`npm run verify:desktop` 可在 DSH `0.4.0-alpha.1` 或 `0.4.1-alpha.2` 的 Electron 环境运行，使用合成会话和脚本模型响应验证工具、重启、分叉与压缩。

DSH `0.4.1-alpha.2` 开启基础自动压缩时，Penro 读取当前服务的全局策略，以及精确匹配服务商和模型的覆盖值。输入预算取窗口乘以阈值比例与窗口扣除预留量两者的较小值，向下取整。窗口为 131,072 时，默认预算为 98,304。单独将全局比例改为 0.6 后，预算为 78,643。单独将该模型预留量改为 50,000 后，预算为 81,072。

手动设置的「可用窗口上限」优先。关闭宿主自动压缩或无法读取策略时，Penro 采用相应版本的默认估算。结果不为正时沿用原有可用空间回退规则。

**Message identity on recorded DSH events** (including legacy events; see the manifest for installable host releases). The host may commit two messages with the
same message ID, even with identical text. Penro keeps the first legacy ID
and identifies later independent occurrences by their immutable event
sequence within this session. Replaying the same event does not add a group.
A host tool-call ID remains a separate idempotency key for the same immutable
tool operation. Do not reuse it for a different operation.

Current-group browsing and edits are refused if the host projection cannot
be matched to events without guessing. In particular, an existing pre-v2
archive with edits or a pending outbox and already-ambiguous events is not
automatically migrated. Keep that archive and the original DSH session log.
Use a fresh archive root to reconstruct what the host log still proves; this
cannot recover unrecorded local-only artifacts or retroactively correct an
old host edit. Opening a correct new archive needs no special setup.

### 1.2.0 已知计量限制
切换模型或重启后，历史未知模型的请求可能被重新计价，造成累计金额变化；不要以面板累计金额作为真实账单。缓存命中显示以明确提供缓存字段的有效回执为分母，注意覆盖数。具体反例见 [对照报告](comparison-v1.2.0.md)。
