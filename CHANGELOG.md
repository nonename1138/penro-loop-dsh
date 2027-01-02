# Changelog

## [1.2.1-dsh.2-candidate.2] — DSH Desktop bridge

- Restore typed PTC parameters for all nine actions and check unsupported schema constraints at execution time.
- Synchronize completed turns and resumed sessions with the archive while protecting outstanding edits.
- Retire expired reminders from later requests through logged, single-event surface replacements.
- Follow global and provider/model pressure settings when available and preserve manual budget overrides.

## [1.2.1-dsh.2-candidate.1] — local Strict Schema / Nullable compatibility candidate

- Adapt the nullable tool schema and empty directional placeholders from upstream v1.2.2 to this edition's existing nine-action DSH tool and two-action Pi tool.
- Accept nullable range endpoints and neutral correction/override flags; keep null text deletion, substantive argument validation, and existing compression, archive, recovery, budget and host operations.
- No other upstream refactor. Independent candidate; not an official release from either project.

## [1.2.1-dsh.1] — DSH 0.4.1-alpha.2 compatibility

- Use the existing headroom calculation on DSH 0.4.1-alpha.2. Preserve explicit budgets, older host defaults, archive formats and compression policies.
- Exercise model switching, repeated append vetoes and recovery in the offline Desktop check.

## [1.2.0] — independent DSH Desktop edition

This release names the frozen independent 1.1.0-dsh.7 build as 1.2.0. It is not the upstream Penro Loop project's release. See [comparison and limitations](docs/comparison-v1.2.0.md). The DSH cumulative cost panel may reprice historical requests after model changes or restart; its totals are not reliable bills. No unverified runtime fixes are included.

- Resolve narrowly defined model-window decorations without guessing family prices; report the scope of partially metered cache observations.
- Align Pi with the active host compaction reserve and per-model overrides; refresh budget and rates on model selection. Preserve the personal fallback and isolated branch/session behavior.
- Validate DSH requests per action before session hydration; preserve existing controls and idempotent valid edits.
- Reduce repeated work in fold preparation while retaining evidence, ordering, and detached public results; add regression and performance probes.
- Verify offline packaging with actual imports, real tokenization, local fold and reopen. Correct host/version guidance and clarify rollback limits.

## [1.1.0-dsh.6]

- Recognize DSH 0.4.0-rc.1 and use its default context headroom, as in 0.4.0-alpha.2. Preserve explicit user budgets and the earlier alpha.1 fallback.

## [1.1.0-dsh.4]

- Resolve nested DSH searches to the enclosing group. Count successful archive rereads once and prevent pure recovery output from being archived again. Mixed output keeps its normal size protection.

## [1.1.0-dsh.2]

- Preserve archive provenance in selected forks and validate portable filesystem behavior.
- Reduce duplicate local projection work in Desktop; public views remain detached.
- See the release verification report for the tested DSH, memory plugin and platform combinations.

## [1.1.0-dsh.1]

- Adapted the optimized ebea307 branch to DSH Desktop 0.3.0-rc.2. Added native Chinese/English status, session panels, bounded archive browsing and plugin settings.
- Integrated session-scoped recovery, durable host receipts, verified fork-local tool output and native compaction coordination. Kept all three policy controllers and the public SPI intact.
- Fixed Windows journal tail repair and shell read-path attribution. Added offline desktop verification with the native DSH runtime.

## [1.1.0]

- Split presets into three tiers: `paper-v1` (strictly frozen paper baseline), `latest` (conservative default with verified bug/accounting/UX fixes and neutral opt-in knobs; alias `vnext`), and `experimental` (opt-in preset for unvalidated behavioral changes: tail `correction`/`override` rewrite guard, decaying archive-miss feedback with quiet-turn `tau` recovery, and compaction-interval offload carry with 256-entry live-session tracking).
- On `latest` and `experimental`, added separate pure and mixed fold estimates (including retained directory tokens), broad-search truncation to 20 matches with a narrowing hint, read-target filtering (skipping failed calls, non-read commands such as `tee`/`rm`/`ls`, and other sessions' offload paths), and optional tuning (`activeWorkHysteresis`, `conservatism`/`lambda`, `lightModel`, `fidelityContract`, `rentCost`).
- Added live Pi and Pi Web session telemetry in the footer status bar (with optional `/penro panel on|off` dashboard and host native compaction counter/notice), stable tool schema across preset switches, fork privacy isolation, private `0700`/`0600` archive permissions, and prose receipt protection.
- Added `npm run verify:latest` for three-preset offline replay and stress comparisons, updated the Pi skill, and added a runnable custom host example, README figures, public benchmark table, and security guidance.

## [1.0.0]

- Froze the paper controller as `v1.0-paper` with offline invariant checks and replay fixtures.
- Introduced the host interface, Pi adapter, versioned context edits, archive retrieval and tool-output offloading.
