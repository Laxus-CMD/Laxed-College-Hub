# V2 traceability matrix

Rule: **no condition is downgraded, bypassed or closed because a mitigation is described.** "Closed" requires the verification evidence named in the row. Statuses: Open, Proposed (design written, not accepted), Accepted (agent approved the design), Verified (evidence exists), Deferred (scheduled to a later phase, still binding).
Agents: ASA, ARA, CRA, VLM, Codex, CI, Owner. Phases refer to the proposal roadmap (P2 prototype to P6 hardening).
Last updated 2026-12-09 (end of the Phase 1 ARA cycle). The design lives in `sync-spec.md` (revision 8). ARA reviewed it six times: CHANGES REQUIRED five times, then **APPROVED WITH CHANGES** on revision 7; revision 8 applies those changes and has not been re-reviewed. "Accepted in design" means ARA accepted the specification; **nothing is Verified until its evidence exists** (Phase 2 simulation, Phase 5 tests and gates). ID note: section D lists the findings from the second ARA review (N1 to N14); the fifth review reused N1 to N12 for different items, which are tracked inside `sync-spec.md` revision history only.

## A. ASA binding conditions (verdict PROCEED WITH CONDITIONS)

| ID | Sev | Condition (short) | Proposed resolution | Verification evidence required | Agent | Phase | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ASA-1 | High | Phase 2 isolated: dev-only, no schema/server/production routing/new dependency on main; Phase 3 needs measured go/no-go incl. iPad and Android tablet | phase2-prototype.md sections 2-5 | Prototype report, device matrix filled, test that prototype is excluded from production build | ASA, Owner | P2 | Proposed (design accepted by ARA; evidence pending) |
| ASA-2 | High | ADR approved before any code stores signed-in V2 docs on device (opt-in, wipe incl. unsynced, sign-in-page deletion) | ADR 1 + proposal sync-spec | Owner-approved ADR; S8 simulation passes | ARA, Owner | before P3 | ADR 1 **approved in principle by the owner; ARA APPROVED at `d312023`; final approval pending Codex review** |
| ASA-3 | High | No caching service worker without a separate ADR superseding the 2026-12-06 no-cache decision; offline = already-loaded tab until then | ADR 2 | Owner-approved ADR; UI copy audit | ARA, Owner | before any SW change | ADR 2 **approved in principle by the owner; ARA APPROVED WITH CHANGES at `d312023` (SF1 applied, not re-reviewed); final approval pending Codex review** |
| ASA-4 | High | No storage provider/plan/quota assumption until owner confirms real limits and costs with sources; no page payload in Postgres until bytea cap and pool impact tested | r2-object-storage-assessment.md; caps in sync-spec 6 | Owner confirmation of plan limits; load test of capped bytea writes against `DB_POOL_MAX` | ASA, Owner | P2 gate for caps; P5 for provider | Proposed (R2 facts verified, billing/spend-cap facts **not found**) |
| ASA-5 | High | Isolated sync lane: own routes, rate keys, body limits, status store; user_id from session; cross-account authorization tests | sync-spec 1, 6 | Tests extending `tests/security.test.ts` and `tests/contract.test.ts` | CRA, CI | P5 | Proposed (design accepted by ARA; evidence pending) |
| ASA-6 | High | Page-level baseRev conflicts create recoverable copies; no silent LWW; test that "Saved" follows transaction completion | sync-spec 3, 4 | S7 simulation; unit test for G6 | CRA | P2 (simulation), P3/P5 (real) | Proposed (design accepted by ARA; evidence pending) |
| ASA-7 | Medium | Dependencies: licence incl. transitive, npm audit, measured bundle behind dynamic import, owner approval; tldraw excluded until licence read; CI/measurement that dashboard bundle does not grow | proposal 4; Phase 2 gate G12/G13 | Recorded scans and measurement | CRA, CI, Owner | P2 | Open |
| ASA-8 | High | Uploads validated by content, parsed in worker only, size/page capped, SVG cannot execute; SPA CSP gap resolved or explicitly accepted | sync-spec; risk 14 | Tests per file type; CSP decision recorded | CRA, Owner | P3 (PDF), P5 | Proposed (design accepted by ARA; evidence pending) |
| ASA-9 | Medium | Migration numbers assigned only at implementation, after 011 to 013 (on `feat/notifications`) and `reserved_times` land; additive, nullable, deploy-order safe, feature-gated through `features` | proposal 14, ARA 8 | Contract test; migration review at merge | CRA, VLM | P5 | Open |
| ASA-10 | Low | Correct the proposal: re-pin notifications SHA, cite backend.md 4.5 MB, plan tier unverified, registry data unverified | Done in proposal (sections 4, 8.3, risk 7, header) | Diff of proposal | Claude | P1 | **Verified** (see proposal; notifications head `c2987e7` should be re-checked at submission) |
| ASA-11 | Medium | Owner confirms decisions 1, 5, 8; ARA reviews data model/API before any schema/API work; 1.10.0 ships first | Your replies on decisions; this ARA cycle | Decision record; ARA approval | Owner, ARA, VLM | before P2 | Partly (decisions confirmed in chat; ARA pending; 1.10.0 not shipped; PR #26 unmerged) |

## B. ARA first-review blocking findings (verdict CHANGES REQUIRED)

| ID | Sev | Finding | Proposed resolution | Verification evidence required | Agent | Phase | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ARA-1 | Blocking | Idempotent sync not designed | sync-spec (opId, persistent duplicate detection, lock order, retention) | S7: lost response, purged op row, concurrent retries; server tests | ARA, CRA | P2 sim, P5 | Accepted in design (ARA sixth review APPROVED WITH CHANGES on rev 7; rev 8 edits not re-reviewed). Verification pending |
| ARA-2 | Blocking | Conflict-copy storage/sync model | sync-spec | S7: copy of copy, same-baseRev double edit, cap reached, reorder vs ink, delete vs edit | ARA, CRA | P2 sim, P5 | Accepted in design (ARA sixth review APPROVED WITH CHANGES on rev 7; rev 8 edits not re-reviewed). Verification pending |
| ARA-3 | Blocking | Wipe on every exit path contradicts V1 behaviour | sync-spec | S8: expired session, blocked deleteDatabase, unsynced parked | ARA, CRA | P2 sim, P5.7 | Accepted in design (ARA sixth review APPROVED WITH CHANGES on rev 7; rev 8 edits not re-reviewed). Verification pending |
| ARA-4 | Blocking | Owner isolation, account pinning | sync-spec 3, 4 | S8: switch account in tab 2; cross-account server tests | ARA, CRA | P2 sim, P5 | Accepted in design (ARA sixth review APPROVED WITH CHANGES on rev 7; rev 8 edits not re-reviewed). Verification pending |
| ARA-5 | Blocking | Transport conflicts with csrfGuard and mount order | sync-spec | Server test with 1 MB cap, bomb test, 413/422 | CRA, CI | P2 measure, P5 | Accepted in design (ARA sixth review APPROVED WITH CHANGES on rev 7; rev 8 edits not re-reviewed). Verification pending |
| ARA-6 | Blocking | Structural ownership, asset verification | sync-spec 1, 7 | Cross-account tests; upload abuse tests; R2 flow in a **test** bucket if authorized | ARA, CRA | P5 | Accepted in design (ARA sixth review APPROVED WITH CHANGES on rev 7; rev 8 edits not re-reviewed). Verification pending |

## C. ARA first-review secondary findings (7 to 14)

| ID | Sev | Finding | Proposed resolution | Verification evidence | Agent | Phase | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ARA-7 | Should-fix | Rate limiter counts requests; per-page PUT starves | Batch endpoint up to 20 pages; own limiter keys; 429 consumes no ops (sync-spec 3, 4) | Load test with a 200-page dirty notebook | CRA | P5 | Proposed (design accepted by ARA; evidence pending) |
| ARA-8 | Should-fix | Migration numbering, bytea storage, indexes, per-user cursor | sync-spec cursor; numbers at merge; `SET STORAGE EXTERNAL`; indexes (user_id, seq), (user_id, doc_id, pos) | Migration review; query plans | CRA | P5 | Proposed (design accepted by ARA; evidence pending) |
| ARA-9 | Should-fix | Tombstones, purge job, object orphans | sync-spec 3, 4, sync-spec | S7 resurrection scenarios; reaper test | ARA, CRA | P5 | Proposed (scheduler needs owner approval) |
| ARA-10 | Should-fix | Old-client omission vs explicit null; unknown fields | Strict zod; newer client to older server gets 4xx; `features` gating | Contract test | CRA | P5 | Open |
| ARA-11 | Should-fix | SW and caching of private data | ADR 2; `no-store` on docs routes; provider headers | Header tests | ARA | before any SW change | Open |
| ARA-12 | Should-fix | Sign-out must aggregate both lanes | sync-spec one exit routine | UI test of aggregated warning | CRA | P5.7 | Proposed (design accepted by ARA; evidence pending) |
| ARA-13 | Should-fix | Multi-tab single writer | sync-spec Web Locks + fallback + BroadcastChannel | S8 | CRA | P2 sim | Proposed (design accepted by ARA; evidence pending) |
| ARA-14 | Should-fix | Quota/eviction/recovery; export streams; quota failure leaves page dirty | 9.6, sync-spec; ADR 1 | G15 | CRA | P2/P3 | Proposed (design accepted by ARA; evidence pending) |

## D. New findings from the ARA re-review (IDs N1 to N14 in the re-review report)

| ID | Sev | Finding | Proposed resolution | Agent | Phase | Status |
| --- | --- | --- | --- | --- | --- | --- |
| N1 | Blocking | Wipe on ended session destroys unsynced work V1 preserves | sync-spec park unsynced | ARA | P2 sim | Proposed (design accepted by ARA; evidence pending) |
| N2 | Blocking | False claim "unreadable to anyone else" | Removed; honest guarantees in sync-spec and ADR 1 | ARA | P1 | Proposed (design accepted by ARA; evidence pending) |
| N3 | Blocking | Tombstone purge resurrection; cursor | sync-spec 3, 4 | ARA | P2 sim | Proposed (design accepted by ARA; evidence pending) |
| N4 | Blocking | Upload abuse, unverified-object cleanup, pending quota | sync-spec | ARA | P5 | Proposed (design accepted by ARA; evidence pending) |
| N5 | Should-fix | No real scheduler on Vercel | sync-spec; owner approval | Owner, VLM | P5 | Open |
| N6 | Should-fix | documents.rev hot row, lock order | sync-spec 3, 4, sync-spec | ARA | P2 sim | Proposed (design accepted by ARA; evidence pending) |
| N7 | Should-fix | Deterministic copy ids collide | opId-derived ids (sync-spec) | ARA | P2 sim | Proposed (design accepted by ARA; evidence pending) |
| N8 | Should-fix | Fixed-window limiter | Batching mandatory | CRA | P5 | Proposed (design accepted by ARA; evidence pending) |
| N9 | Should-fix | No per-user server quota | sync-spec | CRA | P5 | Proposed (design accepted by ARA; evidence pending) |
| N10 | Should-fix | bytea cap before schema accepted | sync-spec caps; Phase 2 measure | ARA | P2 | Proposed (design accepted by ARA; evidence pending) |
| N11 | Note | Wording "resolved" before re-review | Corrected in proposal | Claude | P1 | Verified |
| N12 | Note | 8.2 inconsistent with 19 | `sync-spec.md` supersedes both | Claude | P1 | Verified |
| N13 | Note | Orphaned clientIds of closed tabs | liveTabs reuse (sync-spec) | CRA | P5 | Proposed (design accepted by ARA; evidence pending) |
| N14 | Note | Three separate exit setters | sync-spec single `endLocalSession` | CRA | P5.7 | Proposed (design accepted by ARA; evidence pending) |

## E. Entry gate E6, VLM planning findings, final ARA verification (2026-12-09)

Design acceptance is not implementation and neither is verified evidence. Nothing below is Verified.

| ID | Sev | Item | Resolution | Agent | Phase | Status |
| --- | --- | --- | --- | --- | --- | --- |
| E6 | Medium | 1.10.0 shipped before Phase 2? | ASA: technically unnecessary for Phase 2 (content already on `main`, measurements independent of V1). Recommends decoupling for Phase 2 only, keeping E6 binding for Phase 3, any `main` change, migrations, API and release classification. Conditions: (1) prototype branch never merged, no ready-for-review PR; (2) no `package.json` or lockfile change on `main`; (3) no V1 source edits on `main`, a `src/main.tsx` hook only on the prototype branch; (4) dev-only route or disposable preview with a build-exclusion test; (5) branch cut from a recorded `main` SHA, never rebased onto release-prep, Phase 3 branch cut fresh from post-1.10.0 `main`; (6) that SHA is the G12 baseline, re-measured at Phase 3 entry; (7) E6 binding for Phase 3 and any `main`, migration or API work; (8) no prototype build on the production domain, real API or Neon. | ASA, Owner | before P2 | **Adopted by the owner (2026-12-09) for Phase 2 entry only, under all eight conditions. Still binding for Phase 3, `main` changes, migrations, API and release classification. The condition evidence (build-exclusion test, recorded `main` SHA, G12 baseline) is pending.** |
| FV-1 | Should-fix | ADR 2 link 3 overstated: `useAuthStore.account` is cleared by sign-out and any 401 | Trusted-device owner marker; no offline cold start after sign-out (ADR 1 decision 4, ADR 2 links 3 and 5) | ARA | P1 | Applied in text after `d312023`; not re-reviewed |
| FV-2 | Note | Hand-off step 5 could block resolve forever | Permanent-failure stuck state with Export and discard (sync-spec 4) | ARA | P1 | Applied; not re-reviewed |
| FV-3 | Note | Editorial: `/sw-status` failure = enabled; "will report" minimum client; rollout note | Applied in ADR 2 | ARA | P1 | Applied |
| VLM-1 | Note | Proposal said notifications claims 011, 012; branch has 011 to 013 | Corrected in proposal 2.1 and ASA-9 | VLM | P1 | Applied |
| VLM-2 | #18, #19 | Reconcile before release prep | Fixes were on neither `main` nor any release: preserved as #28; #18 closed (contained in #19) | **Owner decision: keep #19 open until the corrected #28 passes re-review and merges; then close #19 as superseded, link the replacement merge commit and retain its branch** | Open |
| CDX-28 | #28 `1cbafda` | Changes required | (1) a final edit that reverses a save still on its way is lost when the tab closes; (2) client accepts sequence numbers the route refuses (15-digit bound) | Fixed in `73353b4`: the engine remembers what a save of unknown outcome touched and sends the current state of those records with the next save and in the kept entry; one `MAX_SYNC_SEQUENCE` on both sides pinned by the contract test; regression tests fail without the fix | **Awaiting Codex re-review**; the close-and-reopen case is covered in the sync test harness, **not on a device** |
| MIG-1 | #28, notifications | Migration order | **Owner decision: migration 011 is assigned to #28; notifications takes 012 to 014. Stabilization lands first, once #28 passes re-review.** If any shared environment already applied notifications' 011, reconcile that environment's migration history before rollout | Owner, VLM | before release | Open |
| VLM-3 | Should-fix | PR #25 Unreleased omits its own review fixes and cites no commit hashes for the motion polish | Add a Fixed line and hashes before Prepare release | VLM, Claude | before release | Open |
| VLM-4 | Note | Notifications (011 to 013, `web-push`, scheduler, VAPID) is a separate release, not part of 1.10.0; its branch is 6 commits behind `main` | Separate release; rebase and reconcile CHANGELOG and migrations first | VLM, Owner | later | Open |
| VLM-5 | Note | V2 classification: as designed a major (2.0.0); staged minors possible for local-only slices behind a client flag; ADR 1 on-device signed-in storage reverses a recorded privacy decision | Owner decides at Phase 3 and Phase 5 boundaries | VLM, Owner | P3, P5 | Open |

## F. Independent Codex review (owner-coordinated, 2026-12-09)

Codex is independent of the Claude agents; these verdicts are the owner's report of that review. CI passed on all three heads at that time.

| ID | PR | Verdict | Finding | Response | Status |
| --- | --- | --- | --- | --- | --- |
| CDX-25 | #25 `ef32695` then `8bee909` | Changes required, then **passes re-review** | Retry save: refused theme/layout writes were never retried | `retryDeviceWrites()` + tests through the real button, fail without the fix | **Passed Codex re-review; CI passed on `8bee909`; merge held by the owner** |
| CDX-26 | #26 `0359ad1` | Pass (governance content) | Files match `c2987e7`; the three architecture documents the agents reference exist on `origin/main`; VLM needs explicit owner authorization to tag, push, publish or deploy; native agent registration untested | None needed | Pass; **merge still required for E5**; native registration untested |
| CDX-27a | #27 `4d528e4` | Approve ADR 1 | none | none | Approved |
| CDX-27b | #27 `4d528e4` | Narrow change to ADR 2, then **approved** | Cache cleanup must be scoped to an app prefix | `college-hub-shell-<buildId>`; activation, kill switch and emergency worker delete only that prefix; test requirement now lists three separate outcomes | **ADR 2 Codex design approval** |
| VLM-2 | #18, #19 | Reconcile before release prep | Preserve outstanding fixes independent of stale version numbers, then close the superseded PRs | See the reconciliation report | In progress |

## G. Phase 2 started (2026-12-09)

Owner approved Phase 2. Prototype `proto/v2-spike` (commit `b7be881`, from `main` `c3c0323`, local only). **Evidence for the eight E6 conditions is in `phase2-report-1.md` section 4** (conditions 1 to 6 and 8 have evidence; 7 is unchanged). Interim results are desktop, headless, synthetic: **no device result exists; Phase 3 stays blocked.**

| ID | Item | Status |
| --- | --- | --- |
| E5 | PR #26 merged | **Met**: merged at `f754f4b` (reviewed head `0359ad1`, CI passed) |
| E7 | Hosting plan for test devices | LAN dev server (procedure in the report); no hosted build |
| ASA-1 | Isolated prototype, device go/no-go | In progress: isolation evidenced; device matrix **not** filled |
| ASA-7 | Dependencies: licence, audit, bundle | Partly: lazy chunk measured (388 KB gzip JS, 105 KB CSS), G12 passes; transitive licence scan and `npm audit` **not done** |
| P2-1 | Prototype findings feeding the design | The meta record is the authority for page order; saves must not rely on a quiet period; dense pages approach the 512 KiB page cap, so try a binary form |

## H. Phase 2: S7 and S8 simulations, whiteboard budget (2026-12-10)

Evidence in `phase2-report-2.md`. Simulations, desktop, headless; **no device result exists and Phase 3 stays blocked.**

| ID | Item | Status |
| --- | --- | --- |
| S7 | Sync protocol simulation (lost response, edits during conflict resolution, crash during hand-off, recovery after tombstone purge, 300 random interleavings) | **Passed in simulation**; mutation-checked; **not** a real-server or Postgres result |
| S8 | Two tabs, account switching, session expiry, blocked and failed wipe, 300 random walks | **Passed in simulation**; blocked-deleteDatabase assumption **confirmed in real headless Edge**; real BroadcastChannel/Web Locks/eviction not exercised |
| ASA-5, ASA-6, ARA-1 to ARA-4, N1, N3 | Properties these simulations exercise | Design **coherent under the simulated interleavings**; still **not Verified** (needs real server tests and devices) |
| G16 | Whiteboard budget: owner set 420,000 bytes JS and 115,000 bytes CSS (gzip), dashboard loads zero whiteboard assets | **Measured cold: whiteboard-attributable 343,636 JS and 22,173 CSS; dashboard 0 whiteboard assets.** Whole prototype page 422,227 JS (shell included): budget reading to be confirmed by the owner |
| P2-2 | Six proposed spec amendments from the simulations (parked restore never overwrites; endLocalSession clears auth first; per-page in-flight guard; reload on lock acquire; expiry discovered at app start; keep both tombstone checks) | **Proposed, not applied; ARA review required before adoption** |
| ASA-1 | Device go/no-go | **Not met**: device matrix not run |
