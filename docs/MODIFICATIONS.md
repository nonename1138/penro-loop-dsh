# Modification notice — local DSH candidate v1.2.1-dsh.2-candidate.2

Based on the preceding candidate. Changes cover the DSH bridge, its parameter
and budget helpers, DSH tests, delivery metadata and documentation. The shared
core, Pi adapter, desktop client and bundled dependencies are unchanged.

# Modification notice — local compatibility candidate v1.2.1-dsh.2-candidate.1

Based on the exact independent release v1.2.1-dsh.1. This candidate adapts
only strict-provider schema descriptions and nullable placeholder handling
from upstream v1.2.2, PRs #40 and #41. It keeps the nine-action DSH envelope,
two-action Pi envelope, existing range protections, archive evidence,
compression and session recovery. Source edits are limited to src/tool.ts,
src/archive.ts, integrations/dsh.ts, integrations/dsh-tool-validation.ts,
integrations/pi.ts, and relevant regression tests. Type declarations and
dist are rebuilt. Dependencies and engine/host version bounds are unchanged.
No complete upstream snapshot, diagnostic split or unrelated changes are imported.
Not a release by either upstream project.

# Modification notice — independent DSH Desktop edition v1.2.1-dsh.1

This local build extends v1.2.0 for DSH 0.4.1-alpha.2. Changes cover the host version selector, budget field description, manifests, verification and installation notes. The core and the Pi adapter are unchanged.

## Modification notice — independent DSH Desktop edition v1.2.0

Modified distribution of the Apache-2.0 Penro Loop project. Preserve all existing copyrights and licenses; see NOTICE and LICENSE. This edition is maintained independently by the fork contributors. The release carries the frozen 1.1.0-dsh.7 logic, with versioning, packaging, documentation and modification notices updated. Earlier fork changes remain identified in NOTICE/CHANGELOG and git history.

Modified/new source and verification files from the release baseline (not a statement of sole authorship):
- `client.js`
- `integrations/dsh-dashboard.ts`
- `integrations/dsh-tool-validation.ts`
- `integrations/dsh.ts`
- `integrations/pi-budget.ts`
- `integrations/pi.ts`
- `scripts/bench-fold-spi.mjs`
- `scripts/verify-package-contract.mjs`
- `src/archive.ts`
- `src/policy-types.ts`
- `src/runtime.ts`
- `src/spi.ts`
- `tests/dsh-client.test.ts`
- `tests/dsh-tool-validation.test.ts`
- `tests/fold-hotpath.test.ts`
- `tests/model-pricing-observation.test.ts`
- `tests/pi-budget.test.ts`
- `tests/pi.test.ts`
- `tests/price-budget-switch.test.ts`

The JavaScript/declaration files under dist are reproducible compiler outputs of these source changes; metadata in package.json/package-lock.json and the README/CHANGELOG/NOTICE/SECURITY/docs identify the independent edition. This release does not claim official upstream endorsement.
