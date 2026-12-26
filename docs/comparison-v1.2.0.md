# Penro Loop 独立桌面适配版：公开对照与局限

## 1. 致谢和定位

感谢 Xiangjin Xie 的论文 *Penro Loop: The Endless Ascent Inside a Finite Context Window*（[arXiv:2612.27532v1](https://arxiv.org/abs/2612.27532v1)，2026）及 [muzhi-xie/penro-loop](https://github.com/muzhi-xie/penro-loop) 开源实现。论文通过在任务过程综合语义与推理成本来管理上下文，并保留可查询的原始证据。这个思想是本项目工程工作的基础。我们并未发明一个取代原论文的新核心算法，也不以工程适配结果否定原版。感谢上游及相关社区作者，来源与许可见 LICENSE/NOTICE。

本项目是独立维护的 DSH Desktop 适配，不是官方上游发行，版本号独立，不暗示原作者、DSH 或 Pi 的认可。

## 2. 比较对象与方法

以下比较针对个人增强候选 **1.1.0-dsh.7** 的冻结工件，以及官方 **1.2.1** 的正式 npm 发布物、release tag 29f9b7f 与 main 9cff6bd（tag 至 main 只更新市场索引）。在本项目 v1.2.0 的发布中引用该研究是为了说明此前增强的证据和边界，不声称换版命名后所有历史测量自动得到新的重跑验证。

核心源与两个发行包均有固定身份。测试覆盖离线核心策略、实际编译入口、宿主模块、合成模型用量/价格、存储故障与分支取证。主要环境为 Linux、Node 22 和 24；不是生产 Windows GUI 或真正的付费模型会话。初轮测试完成后发生环境重置，部分原始记录未保留；有相同输入或恢复版驱动的实际复跑资料。下文明确选择已实际复跑的关键数值，未把恢复记录当原始日志。

## 3. 核心算法、经济性和实际使用

在匹配配置的198对合成经济情景中，两版逐请求策略决策和账本一致；171对完成，27对在仿真内未完成。仿真未模拟宿主的全部原生恢复，不能把这27组当真实宿主故障。这个结果支持原论文核心思想得到保留，不证明个人版模型更聪明或者同配置下更省钱。

各自默认设置的198对中，171对完成，147对估算成本相同、19对个人更低、5对官方更低。不同模型与缓存复用条件下，均存在整理成本反而增加的反例。两版默认参数部分不同，例如轻量 Flash 的保守度及无宿主设置时的预留 token。比较核心时应锁定配置，不要只比默认值。

在同一合成样例中，两版都保护最近用户请求、可恢复原消息，支持按预设查询、折叠、原文转存与回读。依据字面检索无法保证自动语义记忆：短原文可能仍在摘要线索中命中，埋在长文中段的事实则可能只在主动回读时获得。论文自己的模型评估结果应以原论文为准，不作为本版本的真实模型质量试验。

## 4. 可复测的本地性能证据，而非统一速度倍数

两份冻结源及同依赖重新获取后的本地重复实验，Node 24.24.0、固定种子、同场景，ABBA 每组4个独立进程。512/1024逐轮累计同步，4096组隔离查找和入库（不包含完整折叠）。

| 合成场景 | 官方 1.2.1 | 个人 1.1.0-dsh.7 |
|---|---:|---:|
| 512轮逐次累计同步中位总时间 | 9.046 s | 2.897 s |
| 512轮 journal 逻辑字节 | 1,664,738 | 384,116 |
| 1024轮逐次累计同步中位总时间 | 24.280 s | 6.192 s |
| 1024轮 journal 逻辑字节 | 5,951,124 | 768,574 |
| 4096组首次可查（导入至首次查找，2冷样本/版） | 8.579 s | 2.648 s |
| 4096组热态查找（6样本/版） | 2952.018 ms | 7.589 ms |

两种逐轮日志大小在独立复跑中完全一致，原对象校验通过。同步时间与热查结果会随计算机负载波动，长历史热查优势与大于分词缓存容量且文本高度不同的样例有关，不能把倍数外推到真实日常所有工作。第一次比较的较小/中规模真实分词折叠中官方更快，部分重开、纯原文渲染和某些峰值资源也是上游更有优势。不要以一次测试承诺所有机器、所有任务或端到端模型延迟。

## 5. 持久化、分支及异常恢复

24个预设严格目标已在两种Node版本运行：个人22通过、1严格目标失败、1限制；原版12通过、9未满足严格目标、2限制、1不支持。严格目标包含部分超出公开契约的异常情景，因此不能把差额称为九个官方安全漏洞。共同正常契约的测试结果保留。

- 原版和个人版都能进行正常折叠、还原、合法SPI交互和分支范围隔离。个人版对支持的日志末尾中断、派生缓存重建、已提交回执重放和合作写者发生过期写时的拒绝具备额外防御。
- 在一个非连续选取折叠的合成子分支中，移开父目录后按摘要文件引用取证：个人2/2可读，原版0/2可读，但两版API仍可找回选中的原消息。原版并非物理丢失整个档案。独立引用须依赖可信且完整的原始资料。
- 同稳定call ID提交成功后丢回包并重开重试：个人返回原提交；原版拒绝重试；双方日志都没有重复写入。此实验不证明任意外部副作用恰好一次。
- 把活动实例的派生history文件外部移除后立刻继续折叠，两版都曾报错；重新打开同步稳定ID可恢复合成资料。两版也都不是能够对任意本地合法JSON篡改进行密码学完整性认证的系统。不能从上述结果推断真实硬件断电、任意磁盘损坏或多写者并发都安全。

## 6. DSH 与 Pi 使用差异

- 两版均具备真实DSH、Pi和SPI入口。DSH个人版模型工具提供更多恢复及状态操作，官方侧也有宿主控制命令及文件读取途径；不可误称官方没有冻结。
- 在共同真实Linux宿主模块的确定性模型测试中，两版均验证基本生命周期、冻结、折叠及回读。个人版对已支持的类型化外部上下文在折叠后维持可见；这不是对任何非类型化输入的任意识别保障，也不是实际第三方记忆服务进程的完整集成测试。
- Pi 两版均有核心适配；官方的设置菜单、footer配置、跨重载计数保存更完整。实际模型和当前价卡的切换能力应以宿主配置为准。
- **已知个人候选短板：** DSH金额面板在把未知模型切换为已知模型时，先前通用价格估算可能混入累计金额；重开可能按当前模型重新估算相同的历史，使显示改变。本次重命名未改变运行逻辑，该问题仍然存在。实际离线事件反例：未知模型100,000输入与1,000输出后暂隐藏金额；切 DeepSeek 无新请求却显示 $1.05；随后已知模型的合成请求估价$0.00156，累计成$1.05156；重开同历史累计$0.01716。所有金额均为模拟，不是付费账单。不得用累计金额作真实账单或预算依据。官方没有同等级该金额面板，不据此把缺少功能算作通过同一项测试。

## 7. 版本、分发和迁移

个人版以 DSH 0.4.0-alpha.1 / alpha.2 / rc.1 为精确白名单，官方声明 >=0.3.0-rc.4。运行时的准入检查允许未来版本字符串不等于未来实际运行验证。两版同名插件不能叠装。

官方的标准 npm 分发与更新流程具有优势，个人版提供内置分词器和传递运行依赖的离线包。两种打包策略的压缩体积不代表运行内存或每轮性能。

在小型合成迁移测试中，旧官方目录可由个人读者恢复；带摘要旧档同路径切换读者也能找回原文。反之，将个人档复制给格式不同的官方读者直接读取可能不报错、却出现空视图。旧读者再次收到全量宿主历史后，能重建原消息但不自动恢复个人摘要，且会向副本追加记录。本例原档未动，再由个人读者打开仍可找到原摘要；不能夸张成已物理删除，但这种换版不是无损迁移。

个人版随包 exporter 对符合限制的简单旧格式导出在合成例中可恢复且不覆盖原档，复杂路径引用/证据则主动拒绝。生产环境先停写、保留完整宿主和Penro档案、在副本验证、保留升级后档案与退回前配套备份；不得绕过不支持的迁移检查。

## 8. 场景适配评分（可选工程判断）

This section illustrates transparent preference weights, not measured model accuracy, security probability, or a universal benchmark ranking. Each axis is scored 0–5 from the tested evidence: 5 is adequate on the key tested targets, 4 mostly capable with limitations, 3 functional with a meaningful gap, 2 a major gap, 1 serious weakness, 0 unavailable. Half-points reflect the judgment on observed results; unsupported claims such as actual model answer quality, real billing, Windows GUI and arbitrary hardware failure are not scored. The native suite size is not a source of extra points. We did not repeatedly penalize variants of one fault or treat an unmet stricter-than-contract stress test as a security vulnerability. Sum(weight × score/5); each weight column totals 100.

| Dimension 维度 | Upstream | Desktop | DSH-first weight | General weight | Pi-settings-first weight | Rationale |
|---|---:|---:|---:|---:|---:|---|
| Core policy | 5 | 5 | 15 | 17 | 12 | Shared offline invariants/replays and example equal |
| Retrieval and readable fidelity | 4 | 4.5 | 10 | 12 | 8 | Both recover original objects; layout-marker/Unicode readable edge cases differ |
| Failure and transaction recovery | 3 | 4.5 | 17 | 13 | 10 | Normal contract retained; extra tail/stale-writer/receipt defense; both live derived-file gap |
| Branch evidence isolation | 4 | 4.5 | 10 | 8 | 5 | Both scope and recover originals; child citation portability differs |
| Local performance/resources | 3.5 | 4.5 | 12 | 12 | 8 | Long-history advantages vs smaller folds and reopen counterexamples |
| Matched-config economics | 4 | 4 | 8 | 8 | 7 | Identical offline ledgers; extreme incomplete cases for both |
| DSH controls/external context | 3.5 | 4.5 | 12 | 4 | 0 | Both controls and recovery; typed context and direct-access differences |
| DSH usage/cost display | 3 | 2.5 | 5 | 3 | 0 | Coverage transparency vs Desktop cost-panel repricing defect; no equivalent upstream total panel |
| Pi capabilities | 4.5 | 3.5 | 1 | 8 | 34 | Both real SDK tests; upstream settings/retained counters more complete |
| Host-version compatibility | 4.5 | 4 | 4 | 4 | 5 | Actual shared host checks; upstream additionally validated older DSH rc.4 |
| Cold-cache offline install | 2.5 | 5 | 3 | 2 | 1 | Both install with dependencies; Desktop bundles dependencies |
| Standard distribution | 4.5 | 4 | 1 | 5 | 8 | Upstream established npm/market releases; this fork independently distributed |
| Cross-edition migration | 3 | 3 | 2 | 4 | 2 | Simple supported paths, no general direct lossless round trip |
| Weighted total, DSH-first | 75.5 | 87.7 | 100 | — | — | Preference for Desktop evidence and recovery |
| Weighted total, general | 78.9 | 86.2 | — | 100 | — | Mixed host goals |
| Weighted total, Pi-settings-first | 83.6 | 81.9 | — | — | 100 | Deliberately emphasizes Pi UI and persistence |

原版和桌面版均有适合的使用场景。评分不是质量排行榜，改变目标权重会改变结论；同配置核心规范合格情况相同，不应从这些分数推导模型更聪明、实际账单更低或安全无漏洞。

## 9. 结论与后续验证

面向长期 DSH Desktop 离线工作、原文证据、分支隔离和异常恢复，本适配具有明确工程取舍。面向Pi设置、标准发布及广泛声明的宿主版本，官方实现仍有长处。如果要打分，权重必须反映目标场景，主观工程评分不是测得的绝对质量、安全概率、证明原论文优劣或供不同工作流一刀切使用的榜单。

后续最重要的是持续修复与验证已知估价问题、派生文件异常恢复和操作提示，保留原论文方法与原始证据，不以速度或指标数字交换正确性。真实账单、真实模型答案正确率、Windows GUI、硬件掉电和未来升级兼容需要另外在明确的环境中验证。没有以合成结果假装这些问题已经有答案。

## References

- Xiangjin Xie, *Penro Loop: The Endless Ascent Inside a Finite Context Window*, [arXiv:2612.27532v1](https://arxiv.org/abs/2612.27532v1).
- [Original Penro Loop source](https://github.com/muzhi-xie/penro-loop), [official v1.2.1 release tag](https://github.com/muzhi-xie/penro-loop/tree/v1.2.1).
- [Apache License, Version 2.0](https://www.apache.org/licenses/LICENSE-2.0).
