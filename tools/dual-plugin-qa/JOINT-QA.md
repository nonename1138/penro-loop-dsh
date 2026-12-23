# Real Penro × Stillwater integration (offline synthetic fixture)

This optional test runs the actual DSH 0.4.0-alpha.1 kernel, Penro Desktop backend and Stillwater 0.7.8 Python/SQLite worker. Only the answering model is scripted. It does not exercise either plugin's UI, online model routing, account state or long-running maintenance. It does not distribute Stillwater (separately licensed). Use trusted release code only. The --memory argument is the plugin **software** directory containing package.json and dsh/index.js. Never supply a memory database, existing profile or chat export.

Windows: Python 3.11+ with sqlite3; installed DSH Desktop 0.4.0-alpha.1; prebuilt Penro Desktop package with its runtime dependencies; a clean copy of the Stillwater 0.7.8 release software. Run from this directory (PowerShell variables below are placeholders):

```powershell
$common = @('--electron',$ElectronExe,'--install',$HostRoot,'--penro',$BuiltPenro,'--memory',$StillwaterCode)
python -I -B -X utf8 .\run-joint.py @common --report penro-first.json
python -I -B -X utf8 .\run-joint.py @common --order reverse --report memory-first.json
```

`$ElectronExe` is the installed DeepSeek Harness executable; `$HostRoot` is its `resources/app.asar/dsh` package. Baseline 1.1.0-dsh.1 exhibits a duplicate-host-ID archive failure. Pass `--observe-known-baseline` **only** to characterize it; this intentionally prevents that known defect alone from failing the command. Omit it for release checks. `--only collision` and `--only identity` run a single diagnostic. The JSON report is new-file-only. The runtime signature hashes relative names and bytes of compiled JS beneath dist/, not the whole distribution.

A fresh temporary HOME/USERPROFILE/APPDATA/LOCALAPPDATA, DSH_HOME, separate test profile(s), temp directories and allowlisted environment are supplied. Synthetic sessions run in private directories. Electron runs as Node; no model provider credentials are supplied. Stillwater's optional network provider has no saved settings. Do not connect these checks to a live profile. Diagnostic subprocess stderr can contain local paths; review it before sharing. Prefer a short temporary path on Windows.

Coverage: genuine human capture and cross-session recall, a Penro range edit crossing a real recalled message, original-vs-protected archive checks, repeat recall, fresh-process resume, parent/delegated-child fork cut, a nondelegated side fork that can separately recall a post-cut fact from the same memory profile, fresh-profile negative control, typed messages versus control-looking ordinary text, and two independently committed user messages sharing one host ID. Distinct identical human utterances are expected to remain distinct in storage; a received memory message is not a second captured episode. A protected hint may quote information already folded by Penro; reduction of the original projection is not a deletion or billing guarantee. UTF-8 byte counts refer only to text blocks in this controlled model request, not to tokens or provider billing. Do not broadcast a committed event back to the whole DSH persistence bus: replaying its sequence is not a supported new append.

