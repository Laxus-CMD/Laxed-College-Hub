# College Hub V2: Digital Notebook and Infinite Whiteboard. Phase 1 technical proposal

Status: **DRAFT for approval. No production code has been written.** Nothing here is committed or pushed.
Discovery revision: `origin/main` at `abdd397` plus PR #25 head `256918a`; governance files read from `origin/feat/notifications` (first at `2d2a1d4`; the branch head has since moved to `c2987e7`, re-pin before approval).

> **AUTHORITY NOTE (revision 8).** `sync-spec.md` is the single authoritative specification for the server schema, sync protocol, conflict handling, quotas, local-data and wipe rules, and asset upload. **For every topic it covers, everything else in this proposal (including 2.2, 7, 8.2, 8.3, 9, 12 risks 3, 4, 7 and 12, 16 decision 2, and 18 to 23) is history and may contradict it; `sync-spec.md` wins.** Other sections remain current.

Classification tags used throughout: **[C]** confirmed in the repository or registry, **[A]** assumed, **[P]** requires a technical prototype, **[D]** requires physical device testing, **[U]** requires user approval.

Agent reviews: **ASA, ARA, CRA, VLM and Codex have not been run on this proposal.** I could not invoke registered agents as named subagents; earlier in this project they were run by passing their definitions to a general-purpose subagent. I recommend ASA then ARA on this document before you approve it (section 15).

---

## 1. Executive feasibility assessment

**Verdict: feasible, but not as specified in one release, and three of the spec's constraints conflict with decisions already recorded in the repository.** Those need your decision before Phase 2.

What is realistic:

| Capability | Feasibility | Main risk |
| --- | --- | --- |
| Whiteboard on an embedded engine (Excalidraw candidate) | High | Restyling depth, bundle weight, stylus quality on iPad [P][D] |
| Notebook, custom ink engine (Canvas 2D + Pointer Events + perfect-freehand) | Medium to high | Latency on real tablets [D]; eraser, lasso and transform tools are most of the work |
| PDF import and annotation | Medium | Memory on phones, progressive rendering, PDF.js security hygiene |
| Offline-first documents for guests | High | Browser storage eviction, especially iOS/iPadOS [D] |
| Offline-first documents for signed-in accounts | Medium | **Conflicts with the "accounts never keep data in the browser" decision** (see 2.1) |
| Remote sync of large documents | Medium | New storage provider, cost and limits are unverified [U] |
| Shape recognition, fountain-pen realism | Low value per cost | Defer past the first release |

Challenges to the specification:

1. **Scope.** Notebook, Whiteboard, PDF, library, sync, conflict recovery and export is several releases of work. I recommend shipping in the order: prototype, Notebook (local, no PDF), Whiteboard (local), PDF, remote sync, library polish. Local-first value arrives before any server work.
2. **Whiteboard may be cheaper than the Notebook.** An existing engine gives selection, grouping, alignment, connectors and undo for free. The custom Notebook ink engine is the high-risk part. The spec orders Notebook first; I would prototype both in Phase 2 and let the numbers decide the build order. [P]
3. **"Atomic updates" and "no sync after every stroke" mean the storage unit must be the page (Notebook) or the scene (Whiteboard), not the stroke.** Section 8 follows from that.
4. **Shape recognition and "fountain-style" pens are demo features.** Keep them out of the acceptance bar for the first release.
5. **Synchronization of whole documents to the account via the existing `/api/data/sync` is not viable** (4 MB body cap, last-write-wins on whole records). V2 needs its own lane, as the spec says.

## 2. Existing architecture compatibility report

### 2.1 Verified facts [C]

| Area | Fact | Evidence |
| --- | --- | --- |
| Stack | Vite 8, React 19, Zustand 5, Tailwind 4, TypeScript 7, Vitest 5, `@dnd-kit` | `package.json` |
| Routing | Hash routes from a fixed list: overview, schedule, assignments, grades, notes, admin | `src/lib/route.ts:3` |
| Local storage | Everything persists through a never-throwing `localStorage` wrapper with a memory fallback and a health flag. **No IndexedDB is used anywhere in `src`.** | `src/lib/storage.ts`; grep of `src` |
| Documentation drift | `docs/decisions.md` says V1 persistence is "localStorage / IndexedDB". Code uses localStorage only. | `docs/decisions.md` row 1 |
| Account sync | One document: `GET /api/data` and `POST /api/data/sync`, one revision per account, last-write-wins per record, notes keep both versions, 4 MB body, 120 saves/min | `server/routes/data.ts`, `docs/backend.md` |
| Account data on the device | Decision 2026-11-22: account data is **never written to the browser**. Amended 2026-11-23: only the unconfirmed difference is kept, per account and tab, and deleted on confirmation. Reason: shared and library computers. | `docs/decisions.md`, `src/sync/pending.ts` |
| Server | Express 5 on a Vercel function (`server/vercel.ts`), PostgreSQL (Neon in production, PGlite locally and in tests), zod strict schemas, session cookies, per-user rate limiter in the database | `docs/backend.md`, `server/` |
| Migrations | `001` to `010` on `main`. `011` to `013` exist on `origin/feat/notifications` (verified by VLM; an earlier version of this line said only 011 and 012) and `reserved_times` takes the next free number. V2 numbers must be assigned at implementation time. | `server/migrations`, `docs/decisions.md` (2026-12-06 rows) |
| Object storage | None exists. No blob/S3 dependency. | `package.json` |
| Hosting | Vercel production (app and API) and a GitHub Pages demo with **no API**. Guests only on Pages. | `.claude/agents/version-log-maintainer.md`, `vercel.json` |
| Service worker | Exists only on `origin/feat/notifications`: **no fetch handler and no cache, by recorded decision**, so the app cannot load offline from a cold start. | `docs/decisions.md` 2026-12-06 |
| Reliability UI | `LoadRecovery`, `Notice`, `SyncAlert`, `AccountLoading`, `SaveStatusLine`, `useSlow`, `Skeleton`, error pages exist on `main` (PRs #24, #25). The global sync status store is one-per-account. | `src/sync/`, `src/components/ui/Skeleton.tsx` |
| Account deletion | No account-deletion feature or policy is documented. Tables cascade on user delete; the audit log is purged after 90 days. | `docs/backend.md` |
| Governance | `CLAUDE.md` and the four agent definitions are **not on `main`**; they exist on `origin/feat/notifications`. | `git ls-tree` |
| Tests | `tests/contract.test.ts` pins that client and server field lists match; suite was ~620 tests when I ran it in this project and flaked under CPU load (not re-run for this proposal). | repo |

### 2.2 Conflicts and constraints that need a decision [U]

1. **Offline accounts vs shared-computer privacy.** The spec wants signed-in students to work offline on their documents. That requires a full local copy of notebooks, which reverses decision 2026-11-22 for this data. Proposal: V2 documents are kept on the device **only when the student opts in per device** ("Keep my notebooks on this device"), signed-in documents are removed on sign-out unless opted in, and the sign-in page offers deletion as it does today for pending changes. Needs an ADR that supersedes the earlier decision for V2 documents only.
2. **Cold-start offline needs an app-shell cache.** The notifications decision forbids a caching service worker. "Open the app and edit offline" works only if the tab is already open or the HTTP cache happens to hold the bundle. Honest options: (a) accept that offline means "already loaded tab or installed app", (b) add a versioned app-shell cache that never caches `/api`. Option (b) supersedes a recorded decision. [U][D]
3. **Per-document storage on the server** (section 8) needs object storage for PDFs and images. A provider, cost and limits must be chosen. [U]
4. **Account deletion policy** does not exist yet; V2 should not invent one silently. [U]
5. **`main` lacks CLAUDE.md and the agents.** Merging them from `feat/notifications` is a prerequisite for the governance the spec requires. [U]

## 3. Recommended technology stack

| Concern | Recommendation | Status |
| --- | --- | --- |
| Notebook ink input | Pointer Events (`pointerType`, `pressure`, `getCoalescedEvents`) | [C] API; Safari behaviour [D] |
| Stroke geometry | `perfect-freehand` (MIT) | adopt after prototype |
| Notebook rendering | Native Canvas 2D, own thin layer separation (committed layer, live stroke layer, UI layer), `requestAnimationFrame` batching, `OffscreenCanvas` where available | [P] |
| Notebook object layer (text boxes, images, selection) | DOM/SVG overlay or small custom code. Not Konva (see 4). | [P] |
| Whiteboard engine | **Excalidraw as the lead candidate, gated on prototype**, with a custom Konva build as the documented fallback | [P][U] |
| PDF rendering | `pdfjs-dist` (Apache-2.0), lazy-loaded, worker, one page at a time | [C] licence |
| PDF export | `pdf-lib` (MIT), loaded on demand | [C] licence |
| Local persistence | IndexedDB through `idb` (ISC, 83 KB) or hand-written wrapper; `navigator.storage.persist()` requested after a meaningful action | [C] licence; [D] iOS |
| Remote metadata and page data | Existing Neon PostgreSQL, new tables, new API routes, separate rate limits | [U] |
| Remote assets | S3-compatible object storage, private, signed short-lived URLs. Provider **not chosen**. | [U] |
| Compression | `CompressionStream('gzip')` where available, else store uncompressed | [A], check support |
| Collaboration (CRDTs, Yjs) | **Not adopted.** Collaboration is out of scope; per-page revisions are enough. | decision |

New dependencies kept to the minimum: `perfect-freehand`, `pdfjs-dist`, `pdf-lib`, `idb`, plus the whiteboard engine. No SDK with a paid tier.

## 4. Dependency and licensing comparison

Versions and licences below were read from the npm registry on 2026-12-09 by me; the ASA could not re-check them from the repo, so treat them as **unverified until re-checked at adoption**. Unpacked size is the published package size, **not** the shipped bundle size; bundle cost must be measured. [P]

| Package | Version | Licence | Unpacked | Verdict |
| --- | --- | --- | --- | --- |
| `@excalidraw/excalidraw` | 0.18.1 | MIT | 46.8 MB | Lead whiteboard candidate. Peer React 17 to 19 [C]. |
| `tldraw` | 5.7.0 | "SEE LICENSE IN LICENSE.md" (custom, not an OSI licence) | 16.7 MB | **Do not adopt without reading and approving its terms.** I could not read the licence text in this session. [U] |
| `konva` | 10.13.0 | MIT | 2.0 MB | Fallback scene graph for a custom whiteboard. |
| `react-konva` | 19.3.2 | MIT | 100 KB | Peer React 19 [C]. Only for the whiteboard fallback. |
| `perfect-freehand` | 1.2.3 | MIT | 112 KB | Adopt. Pure geometry, no rendering opinions. |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | 37.6 MB | Adopt, lazy. Keep the licence NOTICE. Disable eval-based font handling and review its advisories before pinning (I recall a 2024 code-execution advisory in older versions; verify). [A] |
| `pdf-lib` | 1.17.1 | MIT | 19.5 MB | Adopt for export. Last release is old; check maintenance before committing. [A] |
| `jspdf` | 4.2.1 | MIT | 30.2 MB | Alternative PDF writer, not needed if `pdf-lib` suffices. |
| `idb` | 8.0.4 | ISC | 83 KB | Adopt (thin IndexedDB wrapper). |
| `dexie` | 4.4.7 | Apache-2.0 | 3.2 MB | Heavier alternative to `idb`; not needed. |
| `yjs` | 13.6.33 | MIT | 2.3 MB | Not adopted: no collaboration in scope. |
| `fabric` | 7.4.0 | MIT | 22.2 MB | Rejected: heavy, object model unsuited to stroke-heavy ink. |

Required before adoption of any of the above: lock-file audit (`npm audit`), transitive licence scan (I did not scan transitive licences; Excalidraw's dependency tree and bundled fonts/assets are unverified [A]), and a bundle-size measurement behind a dynamic import.

### Engine comparison (whiteboard)

My judgments, not measurements.

| Criterion | Excalidraw | tldraw | Konva + custom tools | Pure Canvas custom |
| --- | --- | --- | --- | --- |
| Licence | MIT [C] | Custom, unread [U] | MIT [C] | n/a |
| Time to a usable board | Fast | Fast | Slow (selection, connectors, undo, export are all ours) | Slowest |
| Look and feel control | Limited: embeddable component with theming hooks, hand-drawn style is its identity [A][P] | Good [A] | Total | Total |
| Student diagrams (circuits, UML) | Weaker: hand-drawn aesthetic; no circuit symbols [A] | Similar | Possible with our own shape library | Possible |
| Connectors | Bound arrows exist [A][P] | Yes [A] | Ours to build | Ours to build |
| Accessibility | Canvas-based; keyboard and screen-reader support unverified [A][P] | Unverified | Ours | Ours |
| Persistence format | Own JSON scene, versioned by the library [A] | Own | Ours | Ours |
| Long-term maintenance | Upstream tracks it; we track upgrades | Upstream; licence risk | We own it all | We own it all |

Recommendation: prototype Excalidraw first against a gate list (section 11, Phase 2). If it fails the gates (cannot be themed to College Hub tokens, unacceptable stylus latency on iPad, scene format cannot be wrapped in our versioned envelope, or bundle impact breaks the budget), fall back to Konva with a limited tool set. **Do not decide before the prototype.** [P][U]

## 5. Notebook architecture

### 5.1 Structure

```
Notebook (document)
  └─ Pages[] (ordered)
       ├─ paper template ref  (independent of ink)
       ├─ background ref      (blank | PDF page ref)
       ├─ ink: Stroke[]
       └─ objects: TextBox | Image []
```

- **Page is the unit of storage, sync and conflict.** Per-stroke records would make sync chatty and thumbnails slow; whole-notebook records would make every stroke rewrite everything.
- Paper templates (blank, lined, grid, dotted, engineering, Cornell) are **parameters, not pixels**: `{ kind, spacing, colour, orientation }`. The ink never contains the template.
- Pages are lazily loaded. Opening a notebook loads metadata and the first page; thumbnails are cached small bitmaps in IndexedDB, regenerated if missing.

### 5.2 Rendering (all [P] until measured)

- **Three canvases per visible page:** a committed layer (redrawn only on changes, tiled for large zoom), a live layer for the stroke in progress, and DOM for selection handles and toolbars.
- Pointer path: handle `pointermove` with `getCoalescedEvents()`, append points to a plain mutable array, draw in `requestAnimationFrame`. **No React state and no Zustand update during a stroke.** State is committed once on `pointerup`.
- Pen smoothing and pressure through `perfect-freehand`. Highlighter uses `multiply` or a separate layer with alpha so overlaps do not darken unlike real highlighters. Verify visually.
- Undo/redo: a per-document operation stack of page diffs (add stroke, erase set, transform set), not canvas snapshots.
- Stroke-based eraser: hit-test with an `rbush` (MIT) spatial index per page. Precision (pixel) eraser: **recommend dropping it from V2.0**; it requires splitting strokes and is the least valuable of the eraser modes. [U]
- Lasso: polygon test over the index; transform handles produce a transform operation.
- Stylus-only mode: filter `pointerType === 'touch'` for drawing; touch pans and zooms. Palm rejection beyond that depends on the OS and **cannot be claimed without physical testing** [D].

### 5.3 PDF

- Source PDF stored byte-for-byte as an asset (never modified). Annotation is ink on top of a page ref, so "preserve source" is structural.
- `pdfjs-dist` worker renders only the visible page and one neighbour to a bitmap cache sized to a byte budget; far pages are released.
- Export: `pdf-lib` embeds each page's background and vector-drawn ink (strokes as vector paths to keep text crisp), pages assembled one at a time to bound memory. [P]
- A PDF is untrusted input: validate magic bytes and size, parse in the worker only, disable scripting and eval paths, cap page count and size, and reject encrypted or malformed files with the "unsupported file" state. [A]

## 6. Whiteboard architecture

- A whiteboard document stores one **scene** (the engine's serialized JSON) wrapped in our own envelope: `{ schemaVersion, engine, engineVersion, scene, assetRefs }`. Our envelope is what we version and migrate; the engine's format is treated as an opaque payload we can export but do not rely on internally. This is what keeps the engine replaceable.
- Images are not inlined into the scene on save: they are assets referenced by id, so autosave stays small. [P] (depends on engine API)
- Autosave debounced after a scene change, never during an active gesture.
- Large boards: the engine's own culling is assumed; our budget tests measure it. [P]
- Export: PNG and SVG from the engine; PDF by rasterizing or vector-embedding the SVG through `pdf-lib`. **PDF from a whiteboard is "where technically appropriate"; ship PNG/SVG first.** [U]
- The editor is lazy-loaded behind its own route chunk. The dashboard bundle must not grow. [C requirement, P measurement]

## 7. Shared document infrastructure

```
DocumentRegistry (metadata)        kind: notebook | whiteboard, title, colour/cover,
                                   subjectId, sessionId?, folderId?, flags (favourite, archived)
Payload store (per kind)           notebook: page records; whiteboard: one scene record
Asset store                        content-addressed blobs (sha-256), refcounted
Revision + sync state              per record: localRev, serverRev, dirty, lastSyncedAt
Operation queue (outbox)           durable, idempotent, batched
Backup / export                    .chdoc bundle (zip: manifest.json + payloads + assets)
Error/status surface               reuses Recovery.tsx patterns; own status store
```

- Notebook and Whiteboard share **only** this infrastructure. They do not share a drawing model.
- The document status store is **separate from `useSyncStore`**, whose single `status` belongs to the account's academic data. A failing notebook sync must never show on, or block, the schedule, tasks, grades or notifications. (Spec requirement; also how `SaveStatusLine` and `SyncAlert` stay truthful.) Two indicators, one for each lane, only when relevant.
- Links to subjects and class sessions are **by id with graceful orphaning**: deleting a course leaves the notebook (V1 rule: tasks and notes survive course deletion with no course). A notebook never blocks a course delete.
- Routes: a new full-screen editor route (for example `#/doc/<id>`) outside the sidebar shell, plus a Library entry in the sidebar. `ROUTES` and `useNotFound` need updating; existing hash behaviour is preserved.

## 8. Proposed database and document schemas

**All proposals. Migration numbers are not assigned** (see 2.1). Each new field/table follows V1 rules: nullable additions, zod strict schemas, DB CHECKs, a contract test pinning client and server lists, deploy-order safe.

### 8.1 Client (IndexedDB), database `college-hub-docs`, schema version 1

| Store | Key | Value |
| --- | --- | --- |
| `docs` | `docId` | `{ id, kind, title, cover, colour, subjectId?, sessionId?, folderId?, favourite, archivedAt?, createdAt, updatedAt, lastOpenedAt, schema: 1, owner: 'guest' \| accountId }` |
| `pages` | `[docId, pageId]` | `{ docId, pageId, index, template, background?, strokes, objects, rev, baseRev, dirty, updatedAt }` |
| `scenes` | `docId` | whiteboard envelope (section 6) + `rev`, `baseRev`, `dirty` |
| `assets` | `sha256` | `{ bytes (Blob), mime, size, refs }` |
| `outbox` | `opId` (uuid) | `{ docId, kind, baseRev, payloadRef, attempts, createdAt }` |
| `thumbs` | `[docId, pageId]` | small bitmap, regenerable (never authoritative) |

Stroke encoding: per stroke `{ id, tool, colour, size, points }` where points are a flat `Float32Array`-compatible number array `[x, y, pressure, dt]…` quantized (for example coordinates to 0.1 units). Target is order-of-10 bytes per point before compression. **Measure real strokes before fixing the format**; version it from the first byte (`schema`).

### 8.2 Server (PostgreSQL)

```
documents      id uuid pk, user_id → users ON DELETE CASCADE, kind text CHECK in (...),
               title text, meta jsonb (cover, colour, folder), subject_ref text null,
               session_ref text null, archived_at, deleted_at (tombstone), rev int,
               schema int, created_at, updated_at
doc_pages      doc_id → documents ON DELETE CASCADE, page_id uuid, idx int, rev int,
               payload bytea (gzip) , bytes int CHECK (bytes <= cap), updated_at,
               PRIMARY KEY (doc_id, page_id)          -- whiteboard: a single row, page_id = doc_id
doc_assets     doc_id, sha256 text, mime text, size int, storage_key text, state text,
               PRIMARY KEY (doc_id, sha256)
doc_ops        (optional, phase 5) idempotency table: user_id, op_id, applied_at
```

- Ownership is `user_id` on `documents`; every query joins through it. No endpoint accepts a user id from the client (matches `server/routes/data.ts`: identity only comes from the session).
- `subject_ref`/`session_ref` are **soft references** (text ids from the browser, same as the student-data tables), not foreign keys.
- Whether page payloads live in Postgres or object storage depends on Neon limits and cost, which I could not verify in the repository [U]. Rule of thumb for MVP: page payloads (small, compressed) in Postgres; PDFs and images in private object storage.

### 8.3 API (new, separate from `/api/data`)

`GET /api/docs` (metadata list, `?since=`), `GET /api/docs/:id`, `PUT /api/docs/:id/pages/:pageId` with `baseRev` (409 + current copy on mismatch), `POST /api/docs/:id/assets/upload-url` (size and type validated, signed URL), `DELETE /api/docs/:id` (tombstone). Own rate limiter keys, own body limits, never sharing quotas with academic data. Direct-to-storage uploads because `docs/backend.md` records a 4.5 MB Vercel request limit (a repo-recorded figure; which Vercel plan the project is on is **not established** in the repo). [U]

## 9. Local-first storage and synchronization strategy

1. **Write path:** edits mutate in-memory page state; a debounced save (about 500 to 1000 ms after the last change, and on `visibilitychange`/`pagehide`) writes the dirty page in **one IndexedDB transaction** (page row + outbox row), so a page and its pending operation are atomic. Status shows **Saved on this device** only after the transaction's `complete` event.
2. **Sync path:** an outbox worker batches dirty pages per document, uploads with `baseRev`, and on success marks them clean in one transaction. Operations carry an `opId`, so a retried request after a lost response is idempotent.
3. **Granularity:** page-level revisions. Every save of a page sends the whole page, not the notebook. Bound the page payload (cap and compaction). Periodic snapshots are the same pages; no operation log in the first release. Operation-level sync is deferred until measurements show page payloads are too large. [P]
4. **Conflicts:** server compares `baseRev`; on mismatch it returns the server copy. The client keeps both: the losing version becomes a **recoverable conflict copy** of that page (flagged, visible, restorable). No silent last-write-wins on handwriting. Different pages edited on two devices merge without conflict.
5. **Recovery after crash:** dirty pages and outbox survive in IndexedDB; on open, the editor reconciles and resumes sending. Unsynced-edit warnings on sign-out follow the V1 pattern.
6. **Quota and eviction:** monitor `navigator.storage.estimate()`; warn at a threshold before writes fail; on `QuotaExceededError` show "Local save failed" with **Export my document** as the primary action. Request `navigator.storage.persist()`. **Never describe browser storage as a backup.** Safari/iOS may evict script-written storage for sites not installed to the home screen after a period of non-use (I recall roughly seven days; verify against current WebKit documentation) and iOS Safari may not grant persistence. [A][D]
7. **Schema versioning and migrations:** every record carries `schema`. Migrations are pure functions, applied on read, written back lazily, and **never destructive**: the original payload is retained until the migrated one is confirmed saved. A document with a newer schema than the app opens read-only with an "update the app" notice. A corrupt payload moves to a `quarantine` store and the student is offered export of what is readable.
8. **Backups:** (a) manual and automatic **local export** (.chdoc bundle); (b) server copy is a sync target, not an archive; Neon's provider backups cover the database, objects need their own versioning or backup plan [U]. A signed-in student can export without network; a guest can export without an account.
9. **Account switching and shared devices:** local docs are keyed by `owner`; a document owned by account A is never shown to or synced as account B. Sign-out follows the opt-in rule in 2.2.

### Status vocabulary (never show a state that has not happened)

| State | Meaning | Shown when |
| --- | --- | --- |
| Saved on this device | IndexedDB transaction complete | after `tx.oncomplete` |
| Syncing | outbox request in flight | request started |
| Synced | server confirmed this revision | 2xx for current rev |
| Offline | no connection, changes safe locally | `useOnline` false |
| Sync failed | server/network error, changes safe locally | after retries |
| Local save failed | IndexedDB write refused or quota exceeded | transaction error |

## 10. UI/UX specification

- **Library** (`#/docs`): recents, notebooks, whiteboards, subject collections, favourites, archive; search and filter; preview cards from cached thumbnails; two clear creation actions. Skeletons match card dimensions (reuse `Skeleton` and `useSkeletonVisible`).
- **Editor**: full-screen route; chrome limited to a slim top bar (back, title, status, overflow) and a contextual tool bar that shows tool options only for the active tool. Page navigator is a collapsible side panel with virtualized thumbnails. Fullscreen/focus mode hides everything.
- **Tokens and themes:** all UI uses the existing semantic tokens (five theme families, light/dark). Paper colour is document data, independent of the app theme; "dark paper" is a paper option, not a theme coupling.
- **Touch and pointer:** 44 px minimum touch targets (the app's handles are already 36 to 40 px, so toolbar buttons need sizing review [D]); two-finger pan/zoom; `touch-action: none` on the drawing surface; stylus-only mode.
- **Motion:** document opening and panel transitions use opacity/transform only and honour `prefers-reduced-motion` (existing pattern). **No animation runs on the drawing surface or competes for frames while a stroke is active.**
- **Keyboard:** shortcut map with discoverable hints (`?` overlay); every tool reachable without a pointer except freehand drawing itself, which is inherently pointer-based and documented as such.
- **Errors:** each state in section 8 of the spec gets a screen using `LoadRecovery` / `Notice` patterns, naming the operation that failed and what still works.

## 11. Implementation roadmap with subphases

Each subphase ends with: automated checks, CRA review, resolve blockers, rerun checks, update handoff, record risks (per the spec and `CLAUDE.md`). **VLM is consulted at the end of each phase**, and every phase ends in an explicit approval gate.

**Phase 1 — Architecture and feasibility (this document)**
1.1 Repository audit (done). 1.2 Engine and dependency comparison (done, licences partly unverified). 1.3 ASA review, then ARA review of this proposal. 1.4 ADRs for the decisions in 2.2. 1.5 Owner approval. VLM: record the V2 target as proposed major/minor classification.

**Phase 2 — Isolated prototype** (own branch, dev-only route like `#/lab`, no schema, no server, no production routing)
2.1 Ink spike: pointer events, coalescing, perfect-freehand, rAF, measure latency and frame time on desktop **and a physical iPad and Android tablet**. 2.2 Page model and undo/redo. 2.3 IndexedDB save/reload, kill-tab recovery test. 2.4 Infinite canvas pan/zoom spike. 2.5 Excalidraw embed spike against the gate list: theming, lazy chunk size, stylus, scene envelope, self-hosted assets. 2.6 PDF.js progressive rendering and memory on a 200-page PDF. 2.7 Go/no-go report with measurements. **Stop if drawing or persistence budgets fail.**

**Phase 3 — Digital Notebook** (local-first, guests and accounts, no remote sync yet)
3.1 Document registry and library skeleton. 3.2 Editor shell and page management. 3.3 Pen, highlighter, eraser. 3.4 Selection and transforms. 3.5 Paper templates. 3.6 Text and images. 3.7 PDF import, render, annotate. 3.8 Export (.chdoc, PDF). 3.9 Reliability states.

**Phase 4 — Whiteboard**
4.1 Chosen engine integrated and lazy-loaded. 4.2 College Hub styling and toolbar. 4.3 Persistence through the envelope. 4.4 PNG/SVG export (PDF if justified). 4.5 Large-board performance work. 4.6 Fallback decision point if the gates failed.

**Phase 5 — Integration and remote persistence**
5.1 ADRs and migrations. 5.2 Server routes, ownership checks, rate limits. 5.3 Outbox and sync worker. 5.4 Asset upload and signed access. 5.5 Conflict copies UI. 5.6 Subject/session links, search integration. 5.7 Account switching and sign-out behaviour. 5.8 Backups and recovery UI.

**Phase 6 — Hardening and release**
6.1 Regression suite and contract tests. 6.2 Security review (upload validation, authorization matrix, cross-account tests). 6.3 Offline, interrupted sync, crash and quota-exhaustion tests. 6.4 Physical stylus/tablet matrix. 6.5 Migration and rollback plan. 6.6 Release notes, pilot instructions. 6.7 VLM "Prepare release" on owner request.

## 12. Security and reliability risk register

| # | Risk | Severity | Mitigation | Status |
| --- | --- | --- | --- | --- |
| 1 | Cross-account access to documents or assets | Critical | `user_id` from session only, joins through owner, signed URLs scoped and short-lived, authorization tests per route | Design |
| 2 | Student work lost on storage eviction or quota failure | High | Honest status, export prompt, persist request, quota monitoring, optional server copy | [D] |
| 3 | Malicious or malformed PDF/image/SVG | High | Type and size validation by content, worker-only parsing, no SVG script execution (sanitize or rasterize), size/page caps | Design |
| 4 | Shared-computer retention of private notebooks | High | Opt-in per device; synced data wiped, **unsynced data parked and still readable by the next profile user** (22.5); deletion and export on the sign-in page; honest non-guarantees in 20.8 and ADR 1 | [U] |
| 5 | Sync conflict silently overwrites handwriting | High | Page-level `baseRev`, conflict copies, no silent LWW | Design |
| 6 | Notebook sync degrading academic data sync | High | Separate API, store, rate limits, status | Design |
| 7 | Large payloads exceed platform limits | Medium | Direct-to-storage uploads, page caps, compression. Vercel 4.5 MB per `docs/backend.md`; plan tier and Neon quotas unverified | [U] |
| 8 | Handwriting latency on real tablets | High | Budgeted, measured on devices before Phase 3 | [P][D] |
| 9 | Engine licence or upgrade breakage | Medium | Envelope isolates engine; licence check before adoption | [U] |
| 10 | Bundle growth hurting dashboard load | Medium | Dynamic import, route chunk, size budget in CI | [P] |
| 11 | Schema migrations corrupting documents | High | Non-destructive, retain originals, quarantine, version gate | Design |
| 12 | Deletion/retention inconsistency | Medium | No existing policy, so define before building | [U] |
| 13 | Migration number collisions with notifications and reserved_times | Medium | Assign numbers at implementation time | [C] |
| 14 | SPA CSP for workers, blobs and canvas | Medium | The API sets a strict CSP; I did not find an SPA CSP in `server/app.ts` (verify `index.html` and host headers) | unverified |
| 15 | Flaky CPU-sensitive test suite masking regressions | Low | Run with `--maxWorkers=3`; new heavy tests isolated | [C] |

## 13. Testing and acceptance criteria

Proposed performance budgets (**targets to be validated on representative hardware, not measured**):

| Metric | Proposed target |
| --- | --- |
| Input-to-ink latency (stylus, tablet) | ≤ 2 frames typical, ≤ 1 frame jank-free on desktop [D] |
| Stroke frame rate | steady 60 fps (120 on ProMotion where available) |
| Notebook open (cached, 50 pages) | first page interactive ≤ 1 s on a mid-range tablet [D] |
| Local save latency (one page) | ≤ 100 ms p95 |
| Memory, 200-page PDF notebook | bounded; far pages released; no crash on a low-end phone [D] |
| Whiteboard, 5,000 elements | pan/zoom stays interactive [P][D] |
| Sync payload per stroke-burst | page-level, compressed; target under a few hundred KB per page [P] |
| Dashboard bundle | **no increase** (editor in lazy chunks) |

Acceptance, by category:

- **Automated:** unit tests for stroke encoding, migrations, outbox idempotency, conflict-copy creation; server authorization and cross-account tests; contract test updates; the existing `npm run check`.
- **Offline/failure:** airplane mode editing then reconnect; killed tab mid-stroke and mid-save; quota exhaustion; interrupted upload; corrupt payload; newer-schema document.
- **Reliability:** no "Saved" indicator without a completed transaction (a test asserts this); each error state reachable and recoverable.
- **Devices [D]:** iPad + Apple Pencil, an Android tablet with stylus, a phone, desktop mouse, touch-only laptop. Palm rejection and latency claims are **not made** until observed.
- **Accessibility:** keyboard access to everything except freehand drawing; focus management in dialogs; reduced motion; labelled controls.

## 14. Versioning and release strategy

- Work happens on a dedicated branch off `main` and is merged only by the owner; nothing touches production automatically. (Spec requirement.)
- VLM rules: new documents and tables with older apps still working are **compatible features, a minor bump**; if V2 changes anything older apps cannot read or requires operator action (new storage provider, new environment variables, cron), the **largest change wins**, which likely makes it a major release under the project's rules. I recommend VLM classify at each phase. Proposed, not approved. [U]
- **The pending 1.10.0 minor release (PRs #17, #22, #23, #24) should ship first** so V2 does not inherit an unreleased baseline. `CHANGELOG.md` already has an Unreleased section on PR #25.
- Feature gating: V2 routes and API reports in the `features` list (as V1 does for `taskMode` and `estimate`), so an app published before its API, or a Pages demo, hides what it cannot store.
- Rollback: migrations are additive; disabling the feature flag hides V2 without data loss.

## 15. Agent responsibility matrix

Registered agents exist on `origin/feat/notifications` (`.claude/agents/`) [C]: `architecture-strategy-advisor` (ASA), `architecture-review-agent` (ARA), `code-reviewer` (CRA), `version-log-maintainer` (VLM). No replacement agents were invented.

| Responsibility | Owner | When |
| --- | --- | --- |
| Feasibility and risk | ASA (read-only; PROCEED / WITH CONDITIONS / DO NOT PROCEED) | Before Phase 2, and before Phases 3 to 5 if scope changes |
| Design review (data model, API, state, isolation) | ARA (APPROVED / WITH CHANGES / CHANGES REQUIRED) | After ASA, before each phase's schema/API work |
| Implementation and fixes | Claude | Every subphase |
| Correctness and regression review | CRA (Quick / Feature / Audit; PASS / WITH WARNINGS / CHANGES REQUIRED) | End of every implementation subphase |
| Version classification, changelog, release readiness | VLM, **only on owner request** per `CLAUDE.md` | Start of each phase for classification; after verified merges for the log; "Prepare release" only on request |
| Independent PR checkpoint | Codex, through your established handoff | Every PR, on the candidate head SHA |
| Automated verification | CI | On the latest PR head; verified against that SHA |
| Merge, tag, publish, deploy | **Owner only** | Never autonomous |

Note: `CLAUDE.md` says VLM runs only on explicit request. The spec wants VLM involved throughout. These are reconcilable if your approval of this proposal counts as the standing request for VLM classification at each phase boundary. **Please confirm** [U]. Also note the governance files are not on `main` yet [U].

## 16. Decisions needed from you

1. Merge `CLAUDE.md` and the four agent definitions from `feat/notifications` into `main`? 
2. Offline accounts: opt-in on-device copies of V2 documents (recommended), or guests-only offline?
3. App-shell caching service worker, superseding the no-cache decision, or accept limited offline?
4. Object storage provider and budget for PDFs and images; confirm Neon and Vercel plan limits.
5. Whiteboard engine: authorize an Excalidraw prototype; **do not adopt tldraw** unless you want me to read and bring its licence terms to you.
6. Drop the precision (pixel) eraser and shape recognition from the first release?
7. Ship 1.10.0 before starting V2 work?
8. Does approving this plan count as the standing request for VLM at phase boundaries?

## 17. Not verified in this session

- Bundle size of any candidate (only registry package sizes).
- Transitive licences and advisories of any candidate.
- Excalidraw accessibility, theming depth, connector behaviour and stylus quality.
- tldraw's licence terms.
- Vercel function body limit and Neon storage limits for your actual plans.
- Safari/iOS eviction and `storage.persist()` behaviour, coalesced and predicted event support across browsers.
- Any physical device behaviour.
- ASA, ARA, CRA, VLM and Codex reviews of this document.

## 18. Review record (see also traceability.md)

- **ASA (read-only), 2026-12-09: PROCEED WITH CONDITIONS.** Eleven binding conditions: isolated prototype with a physical-device go/no-go; ADR before any on-device signed-in storage; no caching service worker without its own ADR; no storage provider, plan or quota assumption until confirmed with sources, and bytea payload caps and pool impact tested first; separate sync lane with cross-account tests; conflict copies and a test that "Saved" follows transaction completion; dependency licence/audit/bundle checks; content-validated, worker-only parsing and the SPA CSP gap resolved; migration numbers assigned late and feature-gated; this document corrected; owner confirmation of decisions 1, 5, 8 and 1.10.0 first. Open questions raised: retention for blobs on user delete, shared Neon pool starvation, guest-to-account claim flow, sign-out wipe with unsynced pages, two status indicators visible at once, Pages demo guest-only.
- **ARA (read-only), 2026-12-09: CHANGES REQUIRED.** Six blocking findings. A first design (section 19) was **not** accepted; see the second review below. Findings 7 to 14 are should-fix before Phase 5 schema work and are also listed there. ARA checked sections 5 to 9 against `server/`, `src/sync/` and `useAuthStore`; it did not read `decisions.md` in full.

## 19. SUPERSEDED by section 20. First-pass mitigations kept for the record

**Blocking, resolved in design (the ARA must re-review these before any schema or API work):**

1. **Idempotent sync.** Every page write carries a mandatory `clientId` (one per tab) and `opId`. `doc_ops(user_id, op_id, result, applied_at)` is written in the same transaction as the page write; a repeated `opId` returns the stored result. The server tells its own earlier write from another device's by `clientId` plus `baseRev`, as V1 does (`server/studentData.ts`). Conflict-copy ids are deterministic (hash of page, clientId, baseRev). `doc_ops` has a retention rule (purged by the maintenance job).
2. **Conflict copies are synced rows, not a local-only idea.** A conflict copy is a normal page row with a new `page_id`, a `conflict_of` column and a flag, placed after the original in order. Still to specify before Phase 5: edit to a page tombstoned elsewhere (restore wins over delete, with a notice), concurrent insert at the same `idx` (order by fractional position key, not integer index), the single-row whiteboard (whole-scene conflict copy, accepted and documented), and what bumps `documents.rev` (any page write, in the same transaction).
3. **Wipe on every exit path.** Explicit sign-out, server-ended session and account switch each trigger the same wipe of all V2 local data for that owner. Dirty unsynced pages at wipe time use V1's "sign out anyway" confirmation, aggregated across **both** lanes (V1 engine and documents). Because a session can end with no JS running, the guarantee is: local copies are keyed to the owner, are unreadable to anyone else, are removed at the next app start under a different or no identity, and opt-in is offered only on a device the student marks as their own (never inferred, never defaulted on).
4. **Owner isolation by construction.** One IndexedDB database per owner (`college-hub-docs-<ownerId>`, `guest` for guests); wipe is one `deleteDatabase`. This also removes the cross-account `assets` collision. Every docs request sends `accountId`; the server answers 409 on mismatch, as `/api/data/sync` does. A guest-to-account claim flow modeled on `ImportDialog` is a Phase 5 deliverable.
5. **Transport.** `csrfGuard` requires JSON, so page payloads are sent as JSON (base64 of the gzip bytes, about 33% overhead) **or** the guard gets a reviewed exception for a dedicated content type; decide in Phase 2. `/api/docs` is mounted before the global 10 kb parser with its own limit after auth and rate checks. Size caps (compressed and decompressed) are chosen before the schema is accepted; the server never gunzips without an output bound.
6. **Structural ownership.** `doc_pages`, `doc_assets` and `doc_ops` carry `user_id` with composite foreign keys `(doc_id, user_id)`. Assets: one-key, one-method signed URLs with a short TTL, storage keys namespaced by `user_id`, server-side verification of real size and sha256 after upload (`state` pending to confirmed), and no dedup across documents.

**Should-fix before Phase 5 schema work:** batch endpoint or client coalescing for page saves (rate limiter counts requests); additive migrations numbered at merge time only; `SET STORAGE EXTERNAL` or equivalent for gzipped bytea; indexes `documents(user_id, updated_at)` and `doc_pages(doc_id, idx)` plus a per-user change cursor for `?since=`; page-tombstone representation and a purge job (including object-storage orphans) once a deletion policy exists; strict zod and a clear 4xx for newer clients; `no-store` on new routes and exclusion from any app-shell cache, plus provider-side headers and CSP for signed URLs; Web Locks plus BroadcastChannel for multi-tab; export that streams, and a quota failure that leaves the page dirty and visible.

## 20. Sync, isolation and upload specification (revision 3). SUPERSEDES the schema in 8.2 and all of section 19

Status: proposed, **pending ARA re-review**. Where this section and 8.2/19 differ, this section wins. Numbers (caps, retention) are proposals to be measured in Phase 2 against the repo-recorded 4.5 MB Vercel request limit.

### 20.1 Identity and ownership (structural)

- Every key is scoped by user: `documents PK (user_id, doc_id)`; children `doc_pages PK (user_id, doc_id, page_id)` with `FOREIGN KEY (user_id, doc_id) REFERENCES documents ON DELETE CASCADE`; same for `doc_assets` and `doc_ops`. Client-chosen UUIDs therefore **cannot collide across users and never need a cross-user existence check**: no endpoint can address another user's row, and a missing row is a plain 404 whose body is identical for "not yours" and "does not exist".
- `user_id` comes only from the session. Every docs request also carries `accountId`; mismatch answers 409 (same as `server/routes/data.ts`).

### 20.2 Page write protocol (replaces 8.2 `rev`/`doc_ops` sketch and 19.1)

Page row: `rev` (per-page, +1 per accepted content write), `content_hash` (sha256 of the uncompressed canonical payload), `last_client_id`, `last_op_id`, `last_op_base_rev`, `seq` (change cursor), `pos` (text fractional key), `deleted_at`, `conflict_root` (nullable), `conflict_state`.

A write carries `opId` (unique per logical write, **reused on retry**), `clientId`, `baseRev`, `contentHash`, payload. Server, in one transaction:

1. Rate-limit check **before** parsing or any database write, as `data.ts` does. A 429 consumes nothing; the client backs off by `retryAfter` and the outbox keeps the op.
2. Lock order, always: the `doc_user_state` row (see 20.5), then the `documents` row `FOR SHARE`, then page rows `FOR UPDATE` in ascending `page_id`. A batch of pages locks in that order, so batches cannot deadlock.
3. `INSERT INTO doc_ops(user_id, op_id, ...) ON CONFLICT DO NOTHING RETURNING` as the first write. If it conflicts, return the stored small result (`outcome`, `pageRev`); the client re-reads the page if it needs the copy. Stored results are references, never payloads.
4. **Persistent duplicate detection that does not depend on `doc_ops`:** the write is a duplicate (answered `applied`, nothing changed) if `last_op_id == opId`, **or** `contentHash == page.content_hash` (the page already holds exactly this content, whatever rev it is at). So a retry after the `doc_ops` row was purged cannot create a spurious copy of an already-applied write.
5. Otherwise if `baseRev == page.rev`: apply, `rev + 1`, set `last_*`, `seq`.
6. Otherwise: conflict, see 20.3. The incoming content is **never dropped**: it becomes a copy or the server answers a non-destructive refusal that leaves it dirty on the client.

`doc_ops`: retention 30 days. The client **always keeps the original `baseRev`** of a dirty write, however old (22.1): it never rebases onto the current rev, so an old offline edit can only become a conflict copy, never an overwrite. **Correctness never depends on purge timing, only storage growth does.**
Residual (accepted, and the safe behaviour): a retry of an already-applied older write after the same page was later edited elsewhere produces a conflict copy of that student's own older content. Harmless and recoverable, but visible.

### 20.3 Conflict copies

- A conflict copy is an ordinary page row, `conflict_root` = the **original** page id (never a chain: a conflict on a copy resolves against the same root), `conflict_state = 'open'`, id = hash(root, `clientId`, **`opId`**), so two different edits from one client at the same `baseRev` get different ids and the second is never lost, while a retry of the same op gets the same id.
- Cap: 5 open copies per root. At the cap the server refuses with `409 too_many_conflicts` and the content **stays dirty on the client** until the student resolves; nothing is discarded.
- Resolution is a synced op `resolve(root, keep)`: the kept version becomes the page, losers become tombstoned copies retained 30 days (restorable), counted against quota until purged.
- **Order is field-level, not content:** `pos` is a base-62 fractional key with tie-break `(pos, page_id)`; reorder and insert writes carry only `pos` and last-write-wins by `seq`, so a reorder on one device never conflicts with ink on another. A copy gets a `pos` just after its root. Keys longer than 64 characters trigger an explicit `renumber` op on the document (rare, user-visible, never automatic while offline edits are pending).
- **Delete versus edit, both directions (proposal for owner decision, recommended):**
  - Page deleted on A, edited on B: **deletion stands for display; B's edit is stored as an open conflict copy in a "Recovered pages" tray**, not auto-restored (never resurrects a deliberate delete, never loses an edit).
  - Document deleted, page edit arrives: server answers `410 doc_deleted`; the client keeps the data locally and offers export or "restore as new document". Never silently dropped, never silently recreated.
- Whiteboard single row: same protocol; a whole-scene conflict copy is accepted, subject to the 5-copy cap and the user quota.
- `documents` carries a `meta_rev` for title/cover/links only (last-write-wins by `seq`); it is **not** a conflict basis for pages and is not bumped by page writes, so there is no per-document hot row.

### 20.4 Tombstones, purge and stale clients (resurrection)

- Deletes are tombstones: `documents.deleted_at` and `doc_pages.deleted_at`, each with the `seq` of the delete. Bodies are purged after 30 days; **minimal tombstone rows `(user_id, id, deleted_seq)` are kept 180 days.**
- Per user, `doc_user_state.purged_before_seq` is raised whenever tombstone rows are purged.
- Writes never create: a page write for an unknown document is `404 doc_unknown`; creates are explicit, idempotent by `opId`, and a create for a tombstoned id is `410 doc_deleted`.
- **A create, and every sync, carries the client's `since` cursor. If `since < purged_before_seq` the server answers `resync_required` and accepts nothing.** The client fetches the full listing and reconciles: any local dirty page whose document is gone on the server is held as "no longer on your account" with export or restore-as-new, never silently dropped or recreated. This closes the stale-offline-client resurrection path after purge.
- Ordering uses only the per-user change cursor (20.5), never `updated_at`.

### 20.5 Change cursor

`doc_user_state(user_id PK, seq, purged_before_seq)`. Each docs transaction does `UPDATE ... SET seq = seq + 1 RETURNING seq` first, so the row lock serializes a user's docs transactions in commit order and `?since=` can never skip a row that committed late. This is a deliberate per-user serialization point in the docs lane only (batching keeps it infrequent); it does not touch the academic-data lock (`student_profiles`).

### 20.6 Transport (settles 19.5)

- **JSON only; no `csrfGuard` exception** (a non-JSON type would reopen a no-preflight cross-site path). Page payload = base64 of gzip inside JSON, about 33% overhead, accounted in every limit.
- `/api/docs` is mounted before the global 10 kb parser; limiter first, then a parser limited to **1 MB (post-base64)** per request; batch of at most 20 pages within that total; compressed page ≤ 512 KB. Margin against the 4.5 MB Vercel limit is intentional. [P: measure]
- Decompression bound: `zlib` with `maxOutputLength` (4 MB per page), gzip header checked, abort on exceed. New errors `413 payload_too_large` and `422 payload_invalid`, **non-retryable** (the V1 client already treats 400/413/422 as non-retryable).
- Each user has bounded server footprint: pilot quota 100 MB of page data and 500 MB total with assets, conflict copies and tombstoned copies counted until purged.

### 20.7 Assets (settles 19.6 and the R2 plan)

- The presigned URL cannot be trusted to enforce size or hash (R2 pages do not state that Content-Length or checksum can be signed). **The design does not rely on it.**
- Flow: `POST assets` (declared size, mime, sha256; quota and pending-bytes checks; at most 3 pending, 100 MB pending bytes) inserts `state='pending'` and returns a presigned PUT to `pending/u/<userId>/<assetId>`, TTL 10 minutes, Content-Type signed. Client uploads, then `POST .../complete`. Server: `HEAD` (size must equal declared and be within cap), ranged `GET` of the first bytes for magic-byte validation, then hash verification (R2-stored checksum if the client signed one and R2 reports it, otherwise a streaming hash bounded by a 25 MB pilot cap; **function time limit unverified, Phase 2 gate**), then copy to `u/<userId>/<docId>/<assetId>` and mark `confirmed`. Anything failing is deleted (delete is free).
- **Who deletes unverified objects:** a DB sweep of `pending` rows older than 1 hour, plus an R2 lifecycle rule expiring the `pending/` prefix after 1 day (key layout is prefix-first, see 22.4) and aborting incomplete multipart uploads. Both need your authorization to configure.
- Serving: presigned GET only after an ownership check, short TTL, with `response-content-type: application/octet-stream` and `Content-Disposition: attachment` so nothing renders on the storage origin; the app fetches bytes and decodes in a worker or `createImageBitmap`. **SVG is not accepted as an upload** (rasterize on insert). The server never parses PDFs.
- Deleting a document deletes its objects by prefix; a reaper compares a bounded listing with `doc_assets` for orphans. Dedup never crosses documents; cost is accepted.
- Bucket CORS: production origin only. The SPA CSP gap (risk 14) must be resolved before enabling.

### 20.8 Local data, sessions and wipe (replaces 19.3 and 9.9)

Honest guarantees. **Not guaranteed, and the product must not claim otherwise:** the server cannot remotely delete browser-local data when the device is offline or no page is running; per-owner IndexedDB databases do **not** protect against other users of the same browser profile, same-origin scripts, extensions or devtools (they only stop the app mixing owners); encryption at rest is not a boundary unless the key comes from a secret the next user cannot reach (evaluated in ADR 1); files a student exports are outside our control.

- Local data is classified **synced** (clean) or **unsynced** (dirty pages and outbox). A wipe may remove synced data. **Unsynced data is never silently destroyed:** it is parked, owner-bound, hidden until the same account signs in, with the V1 sign-in-page choices (sign in to recover, export, or explicitly delete).
- **Default (untrusted device):** the working copy exists only while the session is live plus parked unsynced pages. At next load with no valid session, synced data is removed. **Trusted device** is an explicit per-device opt-in the student makes ("this is my own device"); it is an assertion we cannot verify, and it keeps synced data across sign-out until an explicit "remove from this device". Never defaulted on, never inferred.
- One shared exit routine `endLocalSession(reason)` is called from `signOut`, `endedOnServer`, `sessionEnded` and account switching (today each only clears auth state). Explicit sign-out shows one confirmation that aggregates **both** lanes.
- Wipe procedure: exclusive Web Lock on `chdocs:<owner>`, announce on `BroadcastChannel` (fallback: `storage` event), tabs close IndexedDB connections (`onversionchange`), `deleteDatabase`; `onblocked` and failures are retried and **reported**, never assumed done.
- **Cross-tab account change:** each tab checks the owner binding before every local write; on mismatch (auth store `storage` event, `/api/auth/me` on focus, any 409) it stops the editor, flushes dirty pages into the **original owner's** parked database, then rebinds. Never writes A's pages while B is signed in.
- **Single writer per document:** Web Lock `chdoc:<owner>:<docId>`; a second tab opens read-only with "open in another tab". Fallback lease via `localStorage` heartbeat; if neither is available, single-tab warning. Orphaned `clientId`s of closed tabs are reconciled with the existing `liveTabs` approach.
- Guest databases are never auto-attached to an account. Claim is an explicit import (modeled on `ImportDialog`) in Phase 5.

### 20.9 Scheduler

Purges (doc_ops, pending assets, tombstones, orphan objects) need a real scheduler: V1's `cleanUp` runs at process start and on about 5 per cent of logins, and `docs/decisions.md` already says a scheduler needs your approval. **Correctness does not depend on it** (20.2 point 4, 20.4); storage growth does. It is an operator action and counts as a major-release factor for VLM. [U]

## 21. Review record, continued

- **ARA re-review of section 19, 2026-12-09: CHANGES REQUIRED.** Four blocking findings still open, two partial, plus new blockers (wipe contradicting V1 ended-session behaviour, a false "unreadable to anyone else" claim, tombstone purge and stale-client resurrection, upload abuse and unverified-object cleanup). Section 20 is the revision. **It is not accepted until ARA approves it.**

## 22. Revision 4 amendments (binding; they override section 20 where they differ)

Status: proposed, **pending the third ARA review**.

### 22.1 Replay and dedup (ARA NB1, NB2)

- A dirty write keeps its **original `baseRev` forever**. There is no 14-day rebase. Old offline edits become conflict copies (safe); `doc_ops` retention only bounds storage.
- **The server computes `content_hash` itself** from the bounded-decompressed canonical bytes. A client-supplied hash that differs from the computed one is `422 payload_invalid` and nothing is acknowledged, so a wrong or hostile hash can never make the client mark unsent bytes clean.
- Canonical form is specified and versioned (`canon: 1`): stable key order, fixed number formatting. A client that changes canonicalisation yields a visible, harmless copy, not a swallow.
- An "applied" answer always returns the current `rev`, `pos` and `deleted` flag so the client rebases its local row; if the page is tombstoned and the hash matches, the answer is `applied, deleted`.

### 22.2 Client behaviour after a conflict (NB3)

- On `conflict_copy`, the server returns the new copy id, its rev and the root's current rev. **The client switches its working page to the copy** and later edits chain onto it with the copy's rev as base, so one stale session produces one copy, not one per autosave. A banner ("this page changed on another device; your version is kept as a copy") links to the resolve flow.
- A refusal (`too_many_conflicts`, quota, validation) **rolls the transaction back**: no `doc_ops` row, no `seq` bump, so a retry never replays a stored refusal. `too_many_conflicts` is non-retryable with backoff and a visible state; the content stays dirty.
- Docs errors are distinguished by a `code` field, never by HTTP status alone: the V1 engine treats any 409 as "follow session" (`src/sync/engine.ts`), so docs 409s must not be routed through that handler.

### 22.3 Locks, throughput and ordering (NS2, NS3)

- One documented global lock order for **every** docs-lane writer (page write, document create/delete/tombstone, `resolve`, `renumber`, asset `complete`, the purge job): `doc_user_state` first (upsert on first use), then pages in ascending `page_id`. `FOR SHARE` on `documents` is dropped as redundant. Account deletion cascades and bypasses the lane by design (the user is leaving).
- The docs lane runs with a `lock_timeout` and `statement_timeout`; on timeout the answer is `503` with `retryAfter`, so queued tabs cannot hold pool connections (`DB_POOL_MAX` 5 per instance) and starve academic sync. Measured in Phase 2.
- `pos` is last-**arrival**-wins, stated plainly (an offline reorder syncing days later overrides a newer one). The key space is versioned by `pos_epoch`; `renumber` is a server operation that bumps the epoch and rejects `pos` writes from older epochs. A `pos` or edit for a tombstoned page is ignored for `pos` and stored as a recovered copy; copies of a tombstoned root follow the root's purge.
- Aggregate decompression cap per request (8 MB) and async gunzip with `maxOutputLength` (4 MB per page). A typical batch averages about 50 KB compressed per page; 512 KB is the per-page ceiling.

### 22.4 Assets (NB4, NS8)

- **Size is not enforced by the storage layer.** Phase 2 gate: test, in a throwaway **test** bucket you authorize, whether a signed `Content-Length` is honored. Until proven, the flow assumes it is not, and adds: (a) a **global daily upload budget and a kill switch** (environment flag, checked from Neon) so a handful of accounts cannot park tens of GB; (b) pending rows stop counting against the 3-pending cap after their 1-hour expiry, checked at request time and never dependent on the scheduler; (c) if size cannot be enforced, small assets (images up to an app cap of 2 MB) go through the function, and only PDFs use direct upload behind a Cloudflare Worker size check. **That decision needs your approval.**
- **TOCTOU:** the presigned URL expires 10 minutes after issue and may still be live after `complete`. `complete` therefore first **copies the pending object to a server-only key** (`quarantine/u/<userId>/<assetId>`, conditional on the ETag captured at HEAD if R2 supports it, otherwise verified after copy), verifies the copy, then copies to the final key. Verified bytes are the bytes served.
- Lifecycle prefixes match from the start of the key, so the layout is `pending/u/<userId>/<assetId>`, `quarantine/u/<userId>/<assetId>` and `final/u/<userId>/<docId>/<assetId>`. Lifecycle rules apply to `pending/` and `quarantine/`.
- Reconciled with `r2-object-storage-assessment.md` (updated alongside): 25 MB per-file pilot cap, eager verification, 3 pending / 100 MB pending bytes, the key layout above. **Unverified, Phase 2 gates:** signed Content-Length or checksum on R2 presigned PUT, ETag-conditional copy, `response-content-disposition` and `response-content-type` on R2 presigned GET, function duration and memory for streaming hashes.

### 22.5 Local data, parking, wipe (NS5, NS6)

- **Parked unsynced pages are readable by the next user of the browser profile**, by same-origin scripts, extensions and devtools. They carry the same non-guarantee sentence as everything in 20.8, a size and age bound with an expiry warning, and **the sign-in page shows no document titles** (only that unsynced changes exist, for an account the student can name by email as in V1).
- Wipe is **copy, verify, delete**: if the parked copy cannot be written (quota), the wipe does not proceed and the failure is reported. Writers hold `chdoc:<owner>:<docId>`; the wipe takes an exclusive `chdocs:<owner>` lock, signals writers, and interrupted writes are treated as failed (the page stays dirty).
- A 401 alone never triggers a wipe. Wipe of synced data runs only after `/api/auth/me` confirms there is no session. **Product consequence, owner decision:** on an untrusted device an expired session offline costs the student their synced offline notebooks until they sign in again (parked unsynced work is kept). Offline accounts are therefore effectively opt-in per device by design.

### 22.6 Resync and reconciliation (NS4)

- A dirty page whose page tombstone was purged inside a live document goes to the Recovered tray, never recreated by id. A document created offline and never delivered is identified by the client's own `neverConfirmed` flag, so it is never mislabelled "no longer on your account". Offline longer than 180 days is handled by `since < purged_before_seq`: data stays dirty and parked.

### 22.7 Quotas and deletion (NS7)

- Running byte counters live on `doc_user_state`, not a `SUM` per write. Add a **global docs storage cap and kill switch** for Neon pages. Pilot per-user quota is lowered to **25 MB of page data and 100 MB total** until Neon limits are confirmed (ASA-4). Tombstoned copies count until purged, so there is an "empty trash now" hard delete. Account deletion, when a policy exists, deletes R2 objects by prefix as well as rows.
- `404 doc_unknown` and `410 doc_deleted` are handled identically by the client after a purge.

### 22.8 Second re-review record

ARA second re-review, 2026-12-09: **CHANGES REQUIRED**. Owner isolation (B4), structural ownership (B6) and the false-claim fix (N2) were judged resolved; idempotency, conflict copies, wipe, transport and tombstones partially resolved; upload abuse not resolved. New blockers NB1 (replay overwrite), NB2 (client-trusted hash), NB3 (copy cap from autosave), NB4 (upload abuse, TOCTOU, lifecycle prefix). Sections 22.1 to 22.4 address them; 22.3 to 22.7 fold in should-fix NS1 to NS8.

## 23. Third review record

ARA third review of revisions 3 and 4, 2026-12-09: **CHANGES REQUIRED**. Blocking: undefined client row after a conflict and no one-in-flight rule; batch atomicity; asset `complete` holding the user lane lock across R2 I/O without a state machine. Plus stale contradictions across 8.2, 9, 12, 19, 20 and the R2 assessment, a transport-number inconsistency, `resolve` against tombstoned targets, a hash-mismatch stall. All addressed by consolidating into `sync-spec.md` (revision 5), pending the fourth review.

## 24. Review record, continued

ARA fourth to sixth reviews: CHANGES REQUIRED, CHANGES REQUIRED, then **APPROVED WITH CHANGES** on `sync-spec.md` revision 7 (no blocking findings; F1 to F8 are text fixes). Revision 8 applies them; those edits have not been re-reviewed. See `traceability.md`.

## 25. Final verification record

ARA final verification, commit `d312023`: sync-spec rev 8 **APPROVED**, ADR 1 **APPROVED**, ADR 2 **APPROVED WITH CHANGES** (one text fix, applied afterwards, not re-reviewed), overall **APPROVED WITH CHANGES**, nothing blocking. Lines elsewhere in this proposal that still say "Phase 2 gate" for database or storage measurements are history: `sync-spec.md` section 9 applies. Design acceptance is not implementation, and neither is verified evidence.
