# Phase 2 interim report 2: S7 and S8 simulations, whiteboard budget, cold loads

Status: **INTERIM. Not a go/no-go.** Prototype branch `proto/v2-spike`, commit `9b6c7d7` (S7/S8 in `c5bd7bd`), cut from `main` `c3c0323`, **local only, no PR**. S7 and S8 are **simulations of the design in `sync-spec.md` revision 8**: they test whether the protocol is coherent, **not** whether a real server, a real Postgres, or a real browser behaves that way. All results are desktop and headless. **No physical device has been tested; Phase 3 stays blocked.**

## 1. S7: in-memory sync protocol (`src/proto/sim/server.ts`, `client.ts`, `net.ts`, `s7.test.ts`)
A fake server (opId replay, content-equality duplicate, `baseRev` conflict copies with deterministic copy ids, tombstone check first, 5-copy cap and 20 recovered cap, resolve with `seen`, purge watermark and `resync_required`) and a client (edit-version counter, one write in flight per page, hand-off steps 1 to 4 as one durable commit, step 5 `refresh`, resolve with flush, `resync`) with a network that can hold a request before the server or lose the answer after it.

| Scenario | Result |
| --- | --- |
| Lost answer, retry with the same op: no copy | pass |
| Same, with the op record purged before the retry (content-equality dedupe) | pass |
| Student changes the edit again while the answer is lost: final edit kept | pass |
| Delayed original arrives after recovery: replay, no change; with the op record purged it becomes a visible copy and nothing is lost | pass |
| Edits made while the write was in flight are carried onto the copy; later autosaves chain onto it: **one** copy | pass |
| Crash before/after the hand-off commit and before/after step 5: no second copy, no lost edit (four crash points) | pass |
| Second conflict while the first hand-off is unfinished: chain of copies, resolve blocked until step 5 completes | pass |
| Sixth ordinary copy refused, content stays dirty, "Save as new page" works | pass |
| Resolve: flush first, loser tombstoned, late write chained onto the loser becomes a recovered copy | pass |
| Resolve is stale when another copy appeared; resolve cancelled when the flush cannot reach the server | pass |
| Stale client behind the purge watermark resyncs, holds its work, server never recreates the document, old create refused | pass |
| Dirty page whose own tombstone was purged inside a live document goes to the tray, not back by id | pass |
| Edit to a tombstoned page (before any purge) is a recovered copy | pass |
| A write that already knows the tombstone's rev still cannot edit the deleted page (the explicit tombstone check matters here) | pass |
| Deleted document: server stores nothing, data stays on the device | pass |
| **300 random interleavings** (two devices; lost answers, delayed requests released later, crashes and restarts, op purges): the last edit of every device is on the server or still held on the device | pass |

**Checks on the checks (mutations, each caught by at least one test):** hand-off dropping edits made after the snapshot (2 tests incl. the fuzz); tombstone check removed (the dedicated test added for this); retry minting a new op id (2 tests).

## 2. S8: tabs, accounts, expiry, wipe (`browser.ts`, `s8.test.ts`)
A browser with one cookie, one persisted auth state, one database per owner, Web Locks, parked data, trusted-device owners, tabs that can ignore `versionchange`, and a quota switch.

| Scenario | Result |
| --- | --- |
| Tab bound to A while another tab signs in as B: it rebinds before sending, A's unsynced edit stays in A's database, B's server data never receives it, the tab then shows only B's documents; A signing in later recovers and saves it | pass |
| A write attempted before the tab noticed the switch is refused (409) and stays recoverable | pass |
| One writer per document; the second tab is read-only until the first closes | pass |
| A lone 401 wipes nothing; the wipe runs only after `/me` confirms no session; unsynced work is parked; the next account sees none of it; the owner gets it back on sign-in | pass |
| No wipe while the session is valid | pass |
| Trusted device: synced data stays after the session ends, hidden (no offline sign-in), invisible to the next account | pass |
| Blocked `deleteDatabase` is reported, the database and the parked copy both remain, retry succeeds once the other tab lets go | pass |
| Parked copy cannot be written: nothing is deleted | pass |
| **300 random walks** (edits, syncs, sign-ins as A or B, expiry, wipes, tab opens, ignored versionchange, closes): no tab ever shows another account's content; every device's last edit per account stays findable (server, database or parked); the server never holds one account's content for the other | pass |

Mutations caught: tabs never rechecking their binding; wipe skipping the parked copy (4 tests); a lone 401 wiping.

**Real-browser confirmation of the wipe assumption** (headless Edge 158, two tabs, `scripts/proto-idb-block.cjs`): `deleteDatabase` fires `blocked` and stays pending while another tab holds a connection that ignores `versionchange`; it succeeds as soon as that tab closes; if the other tab closes in its `versionchange` handler there is no `blocked` at all. This matches the model.

## 3. Findings for the design (proposed amendments; **not** applied to `sync-spec.md`, which ARA approved; they need ARA before adoption)
1. **Parked restore must never overwrite.** The random walk lost a last edit when a parked page was restored over a newer local page of the same id. Rule: a clash goes to the tray under a new id; restore never overwrites existing pages.
2. **`endLocalSession` clears the auth state first, as part of the same routine.** The walk edited under a stale auth state after a wipe. This is already implied by "one exit routine"; make it explicit.
3. **One write in flight per page must be enforced in the process, not only designed.** A second push during a held first write caused a double hand-off. It is already in the spec (section 3); the implementation needs a per-page guard.
4. **A tab acquiring a document's write lock must reload its working copy from the database** (another tab may have written since). Section 8 says the second tab is read-only; add the reload.
5. **The expired session is discovered at app start by `/api/auth/me`** (or the first request). Until then a tab still shows the account's documents. That is consistent with ADR 1 and must stay in its residual risks.
6. **The explicit tombstone check matters only when a writer already knows the tombstone's revision;** the rev bump on delete and resolve covers the other cases. Keep both.

## 4. What the simulations do not establish
Real IndexedDB transactions and eviction, BroadcastChannel and Web Locks timing, multi-process races, server transactions, lock order, timeouts and pool behaviour on Neon, canonical hashing (the fake server compares content strings), compressed sizes, real-device input and storage, and a real operator. They show the protocol is internally coherent under the interleavings listed, no more.

## 5. Whiteboard budget (owner decision, 2026-12-10) and cold-load measurements
**Budget set by the owner:** 420,000 bytes of gzipped JS and 115,000 bytes of gzipped CSS to open an empty board, counting every chunk loaded automatically on first open, including any dynamically requested locale. **Opening the dashboard must load zero whiteboard assets.**

Method: a production-like build of the prototype (`vite.proto.config.ts`) and of the dashboard served with gzip, a **fresh** headless Edge profile with the cache disabled, sizes taken as gzip -9 of each loaded file (`scripts/proto-coldload.cjs`).

| Cold open | JS (gzip) | CSS (gzip) | Other | Notes |
| --- | --- | --- | --- | --- |
| Prototype page, whiteboard tab, empty board, **everything loaded** | 422,227 | 40,180 | 41,065 (two fonts) | 8 JS files, 2 CSS files; includes the prototype's own shell |
| of which **whiteboard-attributable** | **343,636** | **22,173** | 40,552 (Assistant-Medium and -Regular fonts) | Excalidraw chunk 340,083 plus four small helper chunks, the runtime and the **English locale (346)** |
| of which prototype shell (React, notebook, stores, app CSS) | 78,591 | 18,007 | | would be shared with the dashboard in the real app |
| **Dashboard, guest, production build of the branch** | 179,003 | 19,313 | | **0 requests for whiteboard assets**; 12 requests; page rendered |

Reading against the budget: **whiteboard-attributable 343,636 / 420,000 JS (82%) and 22,173 / 115,000 CSS (19%): within budget with margin.** The **whole prototype page**, shell included, is 422,227, which is 2,227 bytes over the JS figure; that overage is the prototype's own notebook and shell code, not the whiteboard. **I read the budget as the whiteboard's own cost; please confirm that reading** (the alternative reading, everything loaded on the prototype page, narrowly exceeds it). The earlier 388 KB and 105 KB figures were a library-mode estimate and were too high on CSS; these cold loads replace them. The two woff2 fonts (40.5 KB) load automatically and are not counted in the JS/CSS budget; flag if you want them counted. Only the English locale loaded; no other locale was requested. Cold loads were measured on a desktop with caching off; they are not device or network measurements.

## 6. Status of gates after this report
- **E5 met:** PR #26 merged at `f754f4b` (reviewed head `0359ad1`).
- **Still open before any go/no-go:** the physical-device matrix (nobody has run it; no tablet is available to this session), S6 PDF spike, G5 kill-tab trials, G9 at 5,000 elements, a binary stroke encoding trial, Excalidraw theming/keyboard/licence/audit items, and ARA review of the six proposed amendments above.
- **Phase 3 remains blocked** pending device validation and your explicit approval.
