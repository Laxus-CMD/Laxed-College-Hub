# College Hub project workflow

## After substantive implementation

Automatically delegate to the project subagent `code-reviewer` after implementing substantive changes and before marking them complete. This includes changes to behavior, dependencies, security, persistence, sync, migrations, or deployment. Choose **Quick Review** for a localized change, **Feature Review** for a cross-layer feature or high-risk change, and **Architecture Audit** when a system-wide assessment is requested.

The parent session prepares the review evidence. Give the CRA the exact worktree, branch and revision, intended behavior, comparison base, and relevant test results. For a branch review include the committed diff from the merge base plus staged and unstaged changes, even when both touch the same file. List untracked implementation files for the reviewer to read. For large changes send the changed-file inventory and relevant diff sections first; supply remaining sections as needed. Use the actual candidate worktree when it differs from this checkout.

The implementer owns fixes and test execution. Address Critical and High findings and any other blocking findings before completion. Reinvoke the CRA after significant corrections, including the previous findings, the updated diff and regression evidence. A review of an earlier revision or incomplete diff cannot clear the final candidate. Record nonblocking warnings and any outstanding device or environment checks in the handoff.

## Independent verification and release history

Keep Codex as the independent PR checkpoint. Pass the same candidate revision, changes, CRA verdict, unresolved warnings and verification results to Codex through the owner's established handoff. Attribute the CRA, Codex and CI results separately. Verify CI on the actual PR head before merge sign-off.

Use `version-log-maintainer` only on the owner's explicit request and follow its existing workflow. Finalize version logs only after successful verification of the relevant candidate and release facts. Give the VLM the verified revision, checks, merge evidence and separate deployment evidence as applicable. CRA findings do not establish a release, and review sign-off grants no authority to tag, push, publish or deploy.
