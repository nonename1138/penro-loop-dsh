# Reviewed generated-history exceptions (v1.2.0)

The publication gate still requires zero findings. Older versions deliberately tracked compiled distributions that the old path-only rule flagged in every historical patch. The release does not rewrite those commits, remove normal secret/path/content checks, or skip CI.

The exact reviewed release transitions are:
- 688fe59 from 3e61406: 72 compiler output files.
- f9bea15 from 3e61406: the same 72 compiler output files (its other parent 688fe59 contributes no new dist delta).
- f6727bc from f9bea15: 16 output files (12 modifications, 4 additions).

Clean independent builds with the original locked dependencies reproduced 72/72 legacy distribution files and 76/76 current distribution files byte for byte. The legacy release and its merge have the same complete tree. The current release archive is distinguishable by its source/manifest and was independently rebuilt and verified. These reviewed files are normal JS or TS declaration compiler outputs only, not arbitrary build caches, logs or archives.

The versioned review manifest records every exact commit, parent, full dist tree, path, regular mode and old/new Git blob identifiers plus SHA-256 of each actual blob. Addition requires a zero old object; every modified old object is independently checked. It is bound to a fixed SHA-256 of the manifest bytes in the scanner. Git object identifiers are encoded in short fixed-size hex chunks so no input or history content is exempt from the existing secret scanner. On malformed, missing or mismatched review data the gate fails closed. The structured NUL-separated Git diff checks every parent edge and all refs plus HEAD; new unknown generated paths, distinct non-merge commits even with the same bytes, and symlinks/mode changes are not authorized.

One precisely constrained merge replay is allowed for the independent release: an ordinary two-parent PR merge can count an already-reviewed output from the fixed former main parent without treating it as a newly generated artifact, **only if** its other parent descends from f6727bc and both that parent and the merge use the exact reviewed complete dist tree. Other historical edges and all patch contents remain scanned. A squash/cherry-pick/rebase or conflicting modification is not the same object transition and needs separate review. Use ordinary merge commits for this change.

The exception policy is not signature-based authorization against a maintainer with repository write access. Changes to the manifest/digest/merge policy are security-sensitive and require independent review plus explicit maintainer approval, never an automatic expansion. Review artifacts by reproducible clean compilation and exact blob content, not by filename pattern alone.

Regression tests exercise real disposable Git graphs for pinned transitions, ordinary PR merge, malformed review, new path and non-merge commit, detached HEAD, conflict-generated content, and independent extra-term/credential/artifact scanning. The underlying content scanner and CI Gitleaks invocation remain unchanged. This is not a guarantee of no unknown vulnerabilities.
