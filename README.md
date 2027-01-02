# Penro Loop

**v1.2.1-dsh.2-candidate.2 · 本地兼容候选版（非上游或原 fork 正式发行）**。安装前核对本包 [package.json](package.json) 的 `version` / `engines.dsh`，并阅读[离线安装、验证与退回](docs/upgrade-zh.md)。面板与恢复见[中文说明](docs/DSH.md)。本包沿用个人版的档案布局；下方研究数据来自上游研究，不是本包的模型质量或实际账单测量。

- [原版 v1.2.0 下载](https://github.com/nonename1138/penro-loop-dsh/releases/tag/v1.2.0) · [客观测试对比、反例与限制 / Comparison and limitations](docs/comparison-v1.2.0.md)
- 原版将冻结预览 1.1.0-dsh.7 定名为独立 1.2.0（不发布到官方项目/npm）。**DSH 累计金额在切模型或重启后可能错误重估历史用量，不得当作实际账单。** 缓存率只覆盖明确上报缓存字段的回执，须结合覆盖数和分母解释。不要把升级后的档案直接交给旧版或原版读者：它们可能无报错却显示空投影。停写并配套备份、按[受限导出流程](docs/upgrade-zh.md)回退。

We thank Xiangjin Xie for *Penro Loop: The Endless Ascent Inside a Finite Context Window* ([arXiv:2612.27532v1](https://arxiv.org/abs/2612.27532v1)) and the [upstream implementation](https://github.com/muzhi-xie/penro-loop). The paper’s cost-aware context self-management and recoverable original evidence are the foundation of this work. This independent adaptation focuses on local persistence, evidence portability and host integration; it is not endorsed by the paper’s author, DeepSeek or Pi. We preserve upstream and community contributors’ Apache-2.0 attribution in [NOTICE](NOTICE).

**Known issue:** The DSH cost panel can reprice historical requests across model changes or a restart; do not rely on its totals for billing. Cache-hit statistics cover receipts that explicitly reported cached tokens.

[![arXiv](https://img.shields.io/badge/arXiv-2612.27532-b31b1b.svg)](https://arxiv.org/abs/2612.27532)
[![License Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)

Penro Loop keeps long agent sessions within a finite context window. It estimates when summarizing old work will pay off, keeps the current request visible, and stores original messages and large tool outputs on disk for later recovery. Your host keeps its ordered message list and controls model calls.

The controller accounts for providers’ tiered KV-cache pricing and prefix-invalidation economics. Reusing a cached prefix can cost less than processing fresh input. Rewriting an early message can invalidate the cached suffix, so Penro Loop weighs that cost against the savings from carrying fewer tokens on future requests.

![Penro Loop unified context architecture](docs/assets/penro-loop-architecture.svg)

## Harness support & exit matrix

Penro Loop requires two host capabilities to provide its context projection and usage accounting: **(1) projecting or rewriting historical `messages[]` before each model request** (natively or via a user-configured local API endpoint), and **(2) reading per-response `usage` counts**. We intentionally do **not** ship a degraded Skill-only fallback that cannot fold prior turns.

| Tier, host class & representative hosts | Status | How to use | Requirements & trade-offs | How to exit |
| --- | --- | --- | --- | --- |
| **Tier 1 · Native extension (Pi)**<br>Open-hook coding harness (`pi-coding-agent`) | **Available** | Install the extracted local package in Pi and run `/reload` (not the similarly named upstream release). | Private local archive per session; native integration without an added API proxy; host-reported usage and cache-aware policy (provider coverage varies). | Disable or uninstall at any time—Pi keeps its append-only log and disk archives remain plain readable files. Mid-session **freeze mode** (keep existing summaries, pass new turns through untouched) is **in progress**. |
| **DeepSeek Harness Desktop** | **See the exact prereleases in `engines.dsh`** | Install this built local bundle via DSH. | Uses native session records, a dashboard and `/penro` controls. | `/penro freeze` pauses edits. Disabling the bundle leaves committed summaries intact. |
| **Tier 1 · Native extension (other open-hook hosts)**<br>Hosts with native pre-request message & usage hooks (e.g. OpenCode) | **Not shipped in this fork (upstream roadmap)** | The SPI is available for separately developed adapters. | Uses each host’s native lifecycle hooks with zero protocol translation overhead. | Native disable/uninstall returns to host append-only logs; mid-session **freeze mode** planned alongside each adapter. |
| **Tier 1 · Custom agent / SPI**<br>Any custom agent loop or SDK via `penro-loop/spi` | **Available** | Call `sync()` / `renderMessages()` before each provider request and `recordUsage()` after each response. | Host maintains stable message IDs, ordered history, and per-response `usage` reporting. | **Native freeze supported**: stop emitting notices and `replace` calls while keeping existing rendered summaries; remove SPI calls to return to raw history. |
| **Tier 2 · Local API proxy + MCP**<br>External-API hosts accepting a custom `base_url` and MCP tools (e.g. Claude Code, Codex API / custom provider) | **Not shipped in this fork (upstream roadmap)** | No local proxy or MCP server is included. | Requires API key / BYOK / custom `base_url` (never intercepts closed OAuth subscription routes or mutates host databases); disable or raise host auto-compaction to avoid double compaction; Responses API runs in stateless `input[]` mode. | **Freeze pass-through (`freeze`, planned)**: keep existing fold mappings active (preventing full-history bounce-back) while passing all new turns through untouched; restore default `base_url` once the session finishes. |
| **Tier 3 · Append-only Skill / Plugin hosts**<br>Closed subscription routes whose Skill / MCP / Hook APIs cannot rewrite prior `messages[]` (e.g. Codex ChatGPT OAuth, Antigravity default quota) | **Not supported** | — | Host extension APIs are **append-only** and default subscription routes do not expose a user-controlled API endpoint. Full support awaits a host-level pre-request projection hook. | N/A |

## 这次增强怎么取舍
见[功能、反例与保留边界](docs/enhancement-decisions-zh.md)。快速核验实际下载的插件而非仅验证源码，使用[离线包自检](docs/upgrade-zh.md)。

## Use with Pi

```sh
pi install /absolute/path/to/your/extracted/penro-loop
```

Restart Pi or run `/reload`. In Pi TUI and Pi Web, the live footer shows the preset, active input against the model window (`peak`), reclaimed tokens (`saved`), cache hit rate (`cache %`), Penro compactions (`compact`), host native compactions (`native`), and inbound offloads (`offload`). Use `/penro panel on` for a three-line dashboard with logical context and online policy details, and `/penro panel off` to hide it. `/penro widget on|off` is an alias.

Use `/penro status` to inspect the active preset, usage and compactions. When a notice appears, the agent can find completed groups and replace them with a summary using `penro_context`. Follow a summary’s directory to check original evidence. See the [Pi skill](skills/penro-loop/SKILL.md) for examples.

| Behavior | `latest` (default) | `paper-v1` (frozen) | `experimental` (opt-in) |
| --- | --- | --- | --- |
| Archive and offload access | Recognized reads and searches, excluding reported failures and non-read commands | Original path-substring heuristic | Same as `latest` |
| Summary folds | Separate pure and mixed predictions, including retained directory tokens and growth | One bounded retention ratio | Same as `latest` |
| Broad searches | First 20 matches and narrowing hint | Error above 20 matches | Same as `latest` |
| First active-work trigger & tuning | Configurable (`activeWorkHysteresis` default `2.0×`, `lambda` default `1`, optional `rentCost` / `lightModel`) | Fixed at `2.0×`, `lambda = 1` | Same as `latest` |
| Archive feedback | Mainline cumulative rate with capped denominator | Mainline cumulative rate with capped denominator | Decays over time, once per user turn, quiet-turn `tau` recovery |
| Tool output expiry & carry | Mainline reuse horizon (`tau`) and turn-based expiry | Mainline reuse horizon (`tau`) and turn-based expiry | Compaction-interval carry and live-session 256-entry window |
| Summary corrections | Mainline in-place replacement | Mainline in-place replacement | Tail append (`correction: true`) or explicit non-shrinking `override: true` |

Switch with `/penro preset paper-v1`, `/penro preset latest`, or `/penro preset experimental`. Switching resets learned policy estimates and retains the active history and usage totals. For startup, an explicit `preset` takes precedence over `PENRO_PRESET`. Both accept `latest`, `vnext` (alias of `latest`), `paper-v1`, or `experimental`. To install the frozen paper release directly, use `pi install git:github.com/muzhi-xie/penro-loop@v1.0-paper`.

## Use with DeepSeek Harness (`dsh`)

This local edition targets the specific DSH Desktop prereleases named in its manifest; a future release is not implicitly supported. Its [usage guide](docs/DSH.md) covers the bundled Host and Client, session controls and local evidence. Use the included prebuilt package for this edition. For development, run `npm ci --ignore-scripts`, `npm run build`, and `npm run verify:desktop` inside Desktop. The latter uses isolated sessions and scripted provider responses.

## Integrate a custom agent

Use Node.js 22.18+ (24 recommended for verification); run `npm ci --ignore-scripts` followed by `npm run build` in a checkout. Run `node examples/custom-agent-loop.ts` for a [standalone loop](examples/custom-agent-loop.ts) with simulated provider responses and no API key.

```ts
import { PenroLoop, renderMessages } from 'penro-loop/spi';

const loop = new PenroLoop({ session, directory, workspace, usableWindow: 112000 });
const nodes = loop.sync(history);
const outgoing = renderMessages(nodes, new Map(history.map(m => [m.id, m])),
  n => ({ id: n.id, role: 'user', content: 'Prior summary: ' + n.text }));
const notice = loop.buildTransientNotice(true); // true only after new user input
if (notice) outgoing.push({ id: 'notice', role: 'user', content: notice });
const reply = await provider(outgoing);
loop.recordUsage(reply.usage);
```

Keep one writer per private session directory. Supply stable IDs and the full ordered history on every request. Report total input including cached tokens and output once per response, before executing tools. Use `find`, `replace` and `recover` for inspection, edits and retrieval. See the [host interface](src/spi.ts) and [security boundaries](SECURITY.md).

### Reporting reads on latest and experimental

For each tool call, put the tool name, a space and its JSON arguments in `callContents`, keyed by call ID. For example, `{ a: 'read {"path":".penro/history.txt"}' }` identifies a history read. On the result message, set `resultFor: 'a'` and `isError: true` if it failed. For batched results, supply `resultErrors` keyed like `resultContents`. Pi reports failures automatically. Hosts that omit these flags retain the assumption that completed calls succeeded.

The tracker recognizes literal archive paths in custom tool arguments, shell commands, inline scripts and heredocs. It skips known non-read tools and commands, search patterns and shell output destinations. For example, `echo ok && head -n 20 tool-out/t01.txt` counts as a reread, while printing, listing, deleting or editing the path does not. Shell tracking uses the whole call’s reported outcome. It cannot verify individual exit codes, expand variables or tell whether a script actually opened a mentioned file. On `latest`, offload expiry and archive-miss feedback remain on the proven mainline schedule; `experimental` enables the rolling 256-entry late-reread window (`offload_q <= 0.85`) and per-turn decaying archive feedback.

### Optional tuning for latest and experimental

- Set `activeWorkHysteresis` to a positive finite number (default `2.0`). This multiplies the estimated compaction cost that accumulated savings must cover before the first active-work trigger. Try `1.5` for earlier notices or `3.0` to wait longer. Urgent window protection is unchanged. The frozen preset ignores this option.

- Spread `lightModel` from `penro-loop/spi` into the constructor for `lambda: 2` and a five-line fidelity contract. The default multiplier is 1. Higher `conservatism` (alias `lambda`) raises economic action costs while keeping urgent window protection. Enable the instructions alone with `fidelityContract: true`. Pi includes them automatically when configured. Other hosts can append `loop.fidelityContract` to system instructions when defined.
- For local inference, pass a `rentCost` callback. Return finite, nonnegative savings per step in cached-token equivalents. For example, `rentCost: ({ inputTokens, savedTokens }) => savedTokens + ttftSavings(inputTokens, savedTokens) + kvSavings(savedTokens)`. Supply your own measured time-to-first-token and key/value cache memory costs converted to those units. This changes compaction economics, leaving reported billing untouched.
- On `experimental`, you can correct a summary without rewriting a long cached prefix via `loop.replace([{ start_id, text, correction: true }])`, or pass `override: true` when an in-place non-shrinking rewrite is necessary. Both modes retain the original history.

## Historical upstream paper results / 上游历史论文结果

The [paper (arXiv:2612.27532)](https://arxiv.org/abs/2612.27532) compares the **frozen policy** (`v1.0-paper`, preset `paper-v1`) under unified commercial API billing. These are historical upstream research results, not benchmarks of this fork or guarantees of savings. They predate the changes in `latest`.

![Penro Loop Pareto cost-performance frontier](docs/assets/penro-loop-pareto.svg)

| Benchmark and scale | Native (passive) | Billion Context | Penro-Base | Penro Loop |
| --- | ---: | ---: | ---: | ---: |
| 128K LongDS-48 (1,554 questions) | 69.0% · 100% (35 native summaries) | 68.5% · 114% | 68.7% · 84% | **70.3% · 81% (−19%, 0 native summaries)** |
| 272K Multi-step SWE-6 (38 stages) | 0.773 · 100% | 0.805 · 73% | 0.787 · 57% | **0.893 · 59% (−41%, 0 native summaries)** |
| 1M primary-model total (4 runs) | 100% | 39% | 11% | **10% (−90% vs. Native, beats Native on all 4 runs)** |
| 1M LongDS-145Q (`GPT-6 Astra` / `GPT-6.1 Sol`, correct of 145) | 88 / 90 | 91 / 88 | 91 / 101 | **104 (−93% cost) / 105 (−86% cost)** |
| 272K LongDS-145Q sweetspot (`GPT-6.1 Sol` / `DeepSeek-V4.1-Flash (1017)`) | 96 (16.9 h) / 56 (3.5 h) | 77 / 55 | 89 / 45 | **107 (3.8 h, 4.5× faster, 22% cost) / 60 (1.9 h, 1.8× faster, 37% cost)** |

Across five matched 145Q cross-window pairs (including model calls, tool execution, and in-run waits while excluding restart gaps after interruptions), Penro Loop finishes faster in four of five pairs—**3.1×–4.7× faster** on primary models (`GPT-6 Astra` and `GPT-6.1 Sol`) and **1.8× faster** on `DeepSeek-V4.1-Flash (1017)` at 272K—while peaking in data-analysis accuracy at `272K` on both models evaluated across all three windows.

![Penro Loop cross-window sweetspot and wall-clock speedup](docs/assets/penro-loop-sweetspot-speedup.svg)

## Offline verification

After installation, run from the repository root with Python 3.10+ available.

```sh
npm run build
npm run typecheck
npm test
npm run verify:paper
npm run verify:latest
node examples/custom-agent-loop.ts
python3 scripts/security_audit.py
```

The paper check runs invariants and numerical replays. The Tier 1 comparison (`verify:latest`) replays conversation, coding and mixed traces across `paper-v1`, `latest`, and `experimental`, checks for zero native compactions and runs six stress scenarios. Costs are offline estimates. Neither check runs paid benchmarks.

## Roadmap (deferred pending live validation)

Changes without direct live LLM validation are kept out of the default `latest` preset until measured on real trajectories:

- **Promoting `experimental` behaviors to `latest`**: tail summary corrections (`correction`/`override`), decaying archive-miss feedback with quiet-turn `tau` recovery, and compaction-interval offload carry with 256-entry live-session tracking are available opt-in under `preset: "experimental"` pending paired live evaluation.
- **Fractional confidence weighting for inferred script reads**: deferred until labeled real-session shell/script traces quantify actual recall vs. noise.
- **Paired live `latest` vs. `experimental` vs. `paper-v1` benchmark report**: planned on representative long-horizon coding and data-analysis sessions (including `lightModel` presets).
- **Additional harness adapters, Tier 2 proxy & freeze exit**: mid-session freeze mode on Pi, live end-to-end validation of the DeepSeek Harness (`dsh`) adapter, native Tier 1 adapters for additional open-hook harnesses (such as OpenCode), and a Tier 2 local API proxy + MCP integration with freeze pass-through exit for custom-`base_url` hosts, each promoted only after end-to-end validation against the target harness.

## Citation

If you use Penro Loop in your research or engineering work, please cite:

- Xiangjin Xie. *Penro Loop: The Endless Ascent Inside a Finite Context Window*. [arXiv:2612.27532](https://arxiv.org/abs/2612.27532), 2026.

```bibtex
@article{xie2026penroloop,
  title   = {Penro Loop: The Endless Ascent Inside a Finite Context Window},
  author  = {Xiangjin Xie},
  journal = {arXiv preprint arXiv:2612.27532},
  year    = {2026},
  url     = {https://arxiv.org/abs/2612.27532}
}
```
