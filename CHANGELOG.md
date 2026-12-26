# Changelog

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
