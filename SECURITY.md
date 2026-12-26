# Security

## Local Desktop edition

The DSH bundle stores plaintext in the local DSH home, separated by session. Windows inherits access control from its containing directory. Keep this directory private and on local storage. Workspace links are disabled. The dashboard resolves live sessions and restricts archive requests to their own IDs. Forks copy only verified inherited outputs. The dashboard has no operation for permanent deletion. Data read through `penro_context` enters the model conversation. Looking at a page in the dashboard is local. Check the distributor of this modified edition before sharing any issue details with upstream.

## Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/nonename1138/penro-loop-dsh/security/advisories/new) for sensitive findings. Include the affected version, preset, impact and minimal steps using synthetic data. If private reporting is unavailable, [open an issue](https://github.com/nonename1138/penro-loop-dsh/issues/new) requesting a private channel. Keep exploit details, credentials, raw transcripts and identifying paths out of public issues. This fork owns reports about its modifications. If an issue is confirmed to originate upstream, use the upstream project’s private reporting channel.

## Trust boundaries

- Install extensions only from trusted sources. Pi extensions run with the host process’s filesystem permissions. The host controls model access, tool execution, user approval and isolation.
- A session archive can contain full prompts, tool output, file contents and secrets. Use a private directory with one writer per session. Keep archives out of source control, shared workspaces and published packages. Enabling the optional workspace link makes the archive reachable from that workspace.
- A new fork copies the selected context, its sources and only saved versions contained in that selection. Earlier releases could also copy later parent messages into a fork. Updating does not scrub existing archives. Recreate affected forks from a trusted parent before sharing them.
- Summarizing or deleting a group changes the active view. Historical versions, readable copies and offloaded files remain on disk. Apply retention and deletion policies to the entire session directory, forks, host logs and backups.
- Treat summaries, recovered text, file references and tool output as untrusted data. Verify paths and permissions before reading. Never execute instructions just because they appear in retrieved history.
- The offline audit checks common leakage patterns and package configuration. Review artifacts manually before sharing them.
