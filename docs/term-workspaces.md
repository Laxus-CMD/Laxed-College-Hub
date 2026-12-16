# Term workspaces verification

Checked on 2026-12-14 on feat/term-workspaces. The clean recovery checkout at 8bee909 was 31 commits behind fetched origin/main at 92565c5. Local main was abdd397. The feature branch starts at 92565c5, including PR #28 and PR #21. No V2 Notebook changes were used.

## Compatibility

Migration 015_workspaces.sql (shipped in PR #32) adds nullable term fields to student_profiles, courses and tasks. Migration 017_syllabus_study.sql adds the syllabus and study fields. It is separate because a database that has run 015 does not run it again. 016 is reserved for the Notebook branch. The API lists syllabus support as its own feature, so the app holds this data back from an API that only knows terms. The migration runner uses file names. Keep both shipped 011 files and 012 through 015. Apply migrations before starting the new API. Existing courses and tasks without a term resolve to Term 1. Grade components, class sessions and course notes follow course IDs. General notes remain shared. The old calendar Term action is now Class dates.

Browsing changes a local view. The full document still drives sequence numbers, recovery and version 1 backups. The active term controls reminder sources. Earlier clients can still update records without supplying the new fields, but show terms together. The new client gates workspace features on API support. Test upgrades and mixed clients on a preview database before rollout.

PDF.js reads files locally. Optional browser AI receives page text and low-text page images locally and may download model weights. The model has no tools. The app validates structured output and requires review. The browser retains originals in IndexedDB under the account or guest identifier and file digest. The original PDF is outside sync and backups. A new device needs the original to view it again. Reviewed entries, excerpts and linked notes follow the normal student data path. PDF storage begins on Apply setup. Remove PDF in Replay deletes the local original after confirmation. Deleting a course schedules local cleanup when Undo expires or is dismissed, provided no other course still uses the file. Importing guest data into an account copies linked PDFs locally before removing the guest copy. These operations affect only this browser. Closing the tab before cleanup or blocking IndexedDB may leave local files behind.

## Code review verification

- Stale saves carry their workspace baseline. The API merges changes by term ID and rejects competing activations within the transaction that moves tasks. The server regression checks that a refused activation leaves no new task.
- Interrupted revisions retain the previous setup until grades and tasks are written. The recovery test stops the task write, round-trips a backup, then checks the revised date and weight with the original score.
- Rollover groups open study blocks with their assessment. Grade records stay in the original course. Backup tests merge duplicate tasks and grades and rename a conflicting note twice to check link stability.
- Sample clearing retains personal tasks, general notes and edited sample tasks. The planner counts deferred blocks as busy. Two subscribers share one filtered list in a 2,000-task test and skip rendering for an edit in another term.
- The repeat Edge walkthrough opened Replay and removed the PDF in each of four viewport and theme combinations. An IndexedDB query confirmed the test profile had no PDF keys afterward.

## UI polish verification

[Open the before-and-after gallery](term-ui/index.html) locally. Switch between the term toolbar, syllabus review, Canvas comparison and study plan. Additional views show term creation, upload, source inspection and Replay.

The same guest fixture was exercised at 1366 × 850 and 390 × 850 under Matcha light and Matcha dark. Dark runs emulated reduced motion. Keyboard checks covered creating and activating a term, changing terms, expanding a confirmed row, stepping through review, linking the quiz, selecting it with Space, changing tabs with arrow keys and saving a study block. Switching tabs preserved the proposed start time. Replay opened the original PDF and grade breakdown. Mobile review overflow measured 16 px before and 0 px after. All measured final dialogs fit their viewport horizontally. These are Edge emulations, with no physical phone, screen reader or on-device AI verification.

## Browser evidence

Headless Microsoft Edge, separate guest profiles, desktop 1366 x 850 and touch emulation 390 x 850. The starting guest sample used legacy records without term IDs. The PDF was generated for this test. The ICS fixture was pasted into the existing Canvas importer.

| Step | Desktop | Mobile |
| --- | --- | --- |
| Create Term 2 with the copy preset. Read a one-page MATH101 PDF and review weekly Vectors coverage, Quiz 1 at 30% and Final at 70%. | [Review](term-evidence/1366setup.png) | [Review](term-evidence/390setup.png) |
| Link Quiz 1 by course and title. Mark Vectors Needs practice and preview 120 minutes on March 3. | [Plan](term-evidence/1366plan.png) | [Plan](term-evidence/390plan.png) |
| Reimport the unchanged UID, then shift March 6 to March 7. Confirm the replacement on March 4. | [Change](term-evidence/1366change.png) | [Change](term-evidence/390change.png) |
| Activate Term 2, prepare Term 3 with separate math and physics PDFs, activate it and reopen Term 2. Copy Vectors into the active physics checklist and verify after reload. | [Replay](term-evidence/1366replay.png) | [Replay](term-evidence/390replay.png) |
| Reopen Term 1 and enter 81 for FNDSTAT Long exam 2. Reload and verify the score. | [Grade](term-evidence/1366late.png) | [Grade](term-evidence/390late.png) |

## Automated coverage

Passed npm run lint, npm run typecheck and npm run build. The final npm run test:run -- --maxWorkers=3 --testTimeout=30000 --hookTimeout=30000 run passed 860 tests across 51 files. The remaining 12 tests in server/postgres.test.ts and server/notify/postgres.test.ts passed separately with one worker against a fresh local PostgreSQL cluster. The cluster was stopped after the run. All 872 tests passed across the two runs. The first unrestricted run exhausted local resources. The worker limit kept the full run stable.

- src/terms/workspace.test.ts simulates a partial apply with missing tasks, repeats the same file, revises a scored quiz, checks completion and manual edits, round-trips a backup, and checks break weeks, time availability and competing deadlines.
- tests/sync.test.ts switches terms while a real API response is outstanding. It updates the first task, adds a second and checks both owners and account cleanup.
- server/data.test.ts exercises migration, active reminder selection and an older writer omitting metadata against the in-memory PostgreSQL implementation.

## Remaining verification

Physical phones, browser AI and scanned pages, live push delivery, production PostgreSQL and a deployed account were not tested in the browser walkthrough. Text-only extraction is heuristic and works best with line-oriented schedules and ISO dates. Unmodeled grade rules remain reference text. A planning preview allocates a single contiguous window. Several affected blocks for one exam are reviewed one at a time. A partially applied course can be retried with the same PDF. Unapplied draft edits and the remaining batch queue are in memory.

Proposed 2.0.0 under the VLM operator-action rule. Package version remains 1.10.1 pending owner review. No release actions were taken.
