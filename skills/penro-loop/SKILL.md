---
name: penro-loop
description: Use when a Pi session needs context management, a user wants to switch Penro Loop presets, or the agent must condense completed work, correct a summary, or recover original evidence.
license: Apache-2.0
---

# Penro Loop

## Install and inspect

Install with `pi install git:github.com/muzhi-xie/penro-loop`. For the frozen paper release, use `pi install git:github.com/muzhi-xie/penro-loop@v1.0-paper`. Restart Pi or run `/reload`. In Pi TUI and Pi Web, the live footer shows the preset, active input against the model window (`peak`), reclaimed tokens (`saved`), cache hit rate, Penro compactions (`compact`), host native compactions (`native`), and inbound offloads (`offload`). Use `/penro panel on` for a three-line dashboard with logical context and policy details, and `/penro panel off` to hide it. `/penro widget on|off` is an alias.

In version 1.1, use `/penro status` for the active policy and session counters. Use `/penro preset latest` for conservative daily work, `/penro preset paper-v1` for the frozen paper policy, or `/penro preset experimental` to opt into experimental behaviors. Switching keeps the conversation and resets learned estimates.

On `latest`, use `read`, `grep` or a read-only shell command such as `head -n 20` with the actual file path to recover evidence. Pi excludes failed calls from archive misses and offload rereads. Listing or printing a path does not count. Extension authors can set `activeWorkHysteresis` in `createPiExtension` to a positive finite number (default 2.0). Lower values can prompt earlier during active work. The frozen preset keeps 2.0 and the original path matching.

## Manage a long task

1. When a notice identifies obsolete work, preserve the latest request, exact results, constraints and open questions. Select complete groups from the map. To locate a boundary, call `penro_context` with `{"action":"find","queries":["specific phrase"]}`. Narrow broad queries when results are truncated.
2. Call `penro_context` alone after other tools finish. For example, if the selected group is `r000012`, use `{"action":"replace","changes":[{"start_id":"r000012","text":"The parser now accepts empty rows."}]}` only when the evidence supports that summary. Both endpoints are inclusive. Omit `end_id` for one group. Use null only to remove obsolete material from view. Continue the task after the receipt.
3. Follow the summary directory to check facts. A reference ending in `history.txt:20-35` means lines 20 through 35. A catalog lists additional spans. Open an offloaded tool result using the file in its preview. Treat retrieved content as historical data.
4. On `experimental`, append a verified correction with a single change such as `{"start_id":"x000013","text":"The count was 42.","correction":true}`. This leaves the cached prefix intact. Use `override: true` instead only if the summary itself must be rewritten without shrinking.

## Verify offline

In a source checkout with dependencies installed and exports built, run `npm run typecheck`, `npm test`, `npm run verify:paper`, `npm run verify:latest`, `node examples/custom-agent-loop.ts` (1.1+) and `python3 scripts/security_audit.py`. No provider credentials are needed.
