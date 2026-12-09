# Phase 2: isolated technical prototype. Scope, entry and exit criteria, device matrix

Status: **Phase 2 STARTED on 2026-12-09 by the owner's explicit approval** (E5 met: PR #26 merged at `f754f4b`; E7 satisfied by the LAN procedure in `phase2-report-1.md`, which also holds interim report 1). **Phase 3 remains BLOCKED** until every entry criterion below is met and you approve. Phase 3 must not begin without physical-device validation and your explicit approval.

## 1. Entry criteria (all required)

| # | Criterion | Source | Status |
| --- | --- | --- | --- |
| E1 | ARA approves the revised design (`sync-spec.md`) | owner instruction, ARA | **Met for `d312023`** (APPROVED; ADR 1 APPROVED; ADR 2 APPROVED WITH CHANGES). Later text-only edits are not re-reviewed. |
| E2 | ADR 1 (local persistence) and ADR 2 (service worker) reviewed and approved by you | ASA 2, 3 | **Both ADRs approved: owner in principle, ARA, and Codex (design).** The ADR 2 test requirement (three separate outcomes) is an implementation gate. |
| E3 | The eleven ASA binding conditions are satisfied or explicitly scheduled to a later phase (see traceability.md) | ASA | Not met |
| E4 | This scope and these acceptance criteria are reviewed by you | owner instruction | Not met |
| E5 | You confirm decisions: governance files on `main` (PR #26 merged), Excalidraw prototype only, VLM standing request | ASA 11 | Partly: decisions confirmed; **PR #26 Codex verdict PASS (governance content) but still unmerged: E5 requires the merge** |
| E6 | 1.10.0 shipped first | proposal 14; ASA-11 | **Decoupled for Phase 2 entry only, by owner decision (2026-12-09), under all eight ASA conditions in `traceability.md` section E** (disposable branch from a recorded `main` SHA, never merged, no `package.json`/lockfile or V1 source change on `main`, dev-only route or disposable preview with a build-exclusion test, no production domain/API/Neon, G12 baseline pinned to that SHA and re-measured at Phase 3 entry). **E6 remains binding for Phase 3, any change to `main`, migrations, API work and release classification.** |
| E7 | Prototype hosting plan: devices to be used, who tests, how builds reach devices without touching production | this doc | Not met |

## 1a. Owner-approved prototype scope (2026-12-09, in principle)

The prototype validates **technical feasibility, not production-ready functionality.** Nonessential polish and advanced features are deferred until the drawing engines show acceptable performance. Implementation does not begin until the entry gates are formally satisfied.

- **Digital Notebook:** paginated drawing canvas; pressure-sensitive pen; highlighter and eraser; page creation and navigation; paper templates; undo and redo; local persistence; recovery after refresh and browser closure.
- **Infinite Whiteboard:** infinite canvas with pan and zoom; freehand drawing; basic shapes, arrows and text; object selection and manipulation; undo and redo; local persistence.
- **Storage rules for Phase 2:** local-only persistence; synthetic test assets; locally stored PDFs only where an acceptance criterion needs them (S6); **no production storage dependency, no connection to any production Neon database, no real student documents, no cloud object storage, no billing account.**
- Selection, lasso transforms, text boxes and images in the Notebook, shape recognition, PDF annotation export and any remote sync remain **out of the Phase 2 bar** (they appear in the spike list only where needed to prove an engine can support them later).

## 2. Prototype scope (what is built)

Isolation rules (hard):

- Own branch (`proto/v2-spike`) off `main`; never merged to `main`. Its output is a **report and measurements**, not shippable code.
- Dev-only route behind `import.meta.env.DEV`, like `#/lab`, **or** a separately deployed throwaway preview that is not the production domain. Excluded from the production build (a test asserts it).
- **No production database migration, no server route, no production object storage, no real student documents, no account.** Guest-style local data only; synthetic documents only (generated strokes, sample PDFs without personal content).
- No new dependency is added to `package.json` on `main`. Dependencies live on the prototype branch only.
- Any measurement build for physical devices is served from a local network or a disposable preview, with no analytics and no network calls to the real API.

Components, each with its own measurements:

| ID | Spike | Question it answers |
| --- | --- | --- |
| S1 | Ink: Pointer Events, coalesced events, `perfect-freehand`, rAF, layered canvases | Is input-to-ink latency and frame time acceptable on real tablets? |
| S2 | Page model, undo/redo, pen/highlighter/stroke eraser, lasso | Does the data model support the tools without per-stroke React state? |
| S3 | IndexedDB persistence: page + outbox in one transaction, kill-tab recovery, quota errors, `persist()` | Is local save atomic, fast and recoverable? What do iOS/iPadOS actually do? |
| S4 | Infinite canvas pan/zoom, pinch, cursor-centred zoom | Smooth under touch and mouse? |
| S5 | Excalidraw embed behind the gate list (below) | Can it meet College Hub's constraints? |
| S6 | PDF.js progressive rendering of a 200-page PDF, memory ceiling | Does it stay within memory on a low-end phone and iPad? |
| S7 | Sync-protocol simulation: **in-memory fake server** implementing `sync-spec.md` (idempotent retry, lost response, conflict copies and the conflict hand-off including edits made after the in-flight snapshot and a crash mid-hand-off, resolve with flush, tombstone resurrection, resync, asset lease takeover with a zombie attempt and stuck `verifying` rows) as a test harness, no HTTP, no Neon | Is the protocol coherent under adversarial interleavings before any real server code exists? |
| S8 | Account-isolation simulation: two tabs, account switch, expired session, wipe with blocked `deleteDatabase` | Does the owner-binding and wipe design behave as specified? |

S5 gate list (all must pass or the fallback decision is triggered): themeable to College Hub tokens in light and dark; lazy chunk size within the budget and **no growth of the dashboard bundle**; stylus latency within budget; scene wrapped in our versioned envelope without relying on its internal format; self-hosted assets (no CDN fonts); no storage of its own outside our persistence (check localStorage/IndexedDB writes); keyboard and focus behaviour measured; transitive licence scan and `npm audit` recorded.

## 3. Budgets and go/no-go criteria (defined before implementation)

Targets are proposals to be confirmed by you; they are **thresholds the prototype must beat**, measured on the devices in section 4. "p95" means the 95th percentile over at least 200 strokes per condition.

| ID | Metric | Go | No-go |
| --- | --- | --- | --- |
| G1 | Pen input-to-first-paint latency (iPad + Pencil, tablet + stylus) | p95 ≤ 50 ms | p95 > 80 ms |
| G2 | Frame time while inking, p95 | ≤ 16.7 ms (60 fps) on desktop and tablets | > 25 ms |
| G3 | Long tasks (> 50 ms) during an active stroke | 0 | any recurring |
| G4 | Local save of one dirty page, p95 | ≤ 100 ms | > 250 ms |
| G5 | Kill tab during autosave, then reopen | 0 lost completed strokes after 100 trials per device; at most the stroke in progress | any loss of a completed stroke |
| G6 | "Saved on this device" shown before the transaction completes | never (asserted by test) | ever |
| G7 | Open a 50-page notebook (cached), first page interactive | ≤ 1 s mid-range tablet | > 2.5 s |
| G8 | 200-page PDF, 15 minutes of paging and zoom | no crash, JS heap stays under the device budget set from measurement, far pages released | crash or unbounded growth |
| G9 | Whiteboard with 5,000 elements: pan/zoom | ≥ 30 fps sustained | < 20 fps |
| G10 | Palm rejection with stylus-only mode | no stray marks across the scripted palm-rest test on each device | stray marks that cannot be filtered |
| G11 | Two-finger pan/zoom while a stylus is down elsewhere | no accidental ink, no stuck state | stuck gesture |
| G12 | Dashboard bundle change from the editor chunks | none (editor lazy-loaded) | any growth |
| G13 | Excalidraw gate list (S5) | all pass | any fail, then fallback decision |
| G16 | Whiteboard cold open (owner budget 2026-12-10) | whiteboard-attributable JS ≤ 420,000 bytes gzip and CSS ≤ 115,000 bytes gzip, all chunks loaded automatically on first open of an empty board, including any locale; the dashboard loads **zero** whiteboard assets | any excess, or any whiteboard asset on the dashboard |
| G14 | Protocol simulation (S7, S8) | all scripted scenarios pass, including lost response + purged op row, stale client after tombstone purge, double conflict, a second conflict arriving while a hand-off refresh is pending, a tombstone-path copy, edits made after the in-flight snapshot, a crash at each hand-off step, resolve with flush and stored-result replay, an asset zombie attempt and a stuck `verifying` row, a lease-expiry takeover counted as transient, account switch mid-edit | any silent loss or duplicate, or resurrection |
| G15 | Storage eviction and quota | behaviour documented per browser; quota failure leaves page dirty and visible with Export offered | silent loss |

Two or more no-go results on S1 to S3 end the Notebook approach and trigger an ASA re-assessment. A no-go on S5 triggers the Konva fallback evaluation, not an automatic switch.

## 4. Physical-device testing matrix

Every cell is **not tested** until a person records a result. I cannot run these; results come from you or your testers, recorded with device model, OS, browser version and build id.

| Condition | iPad + Apple Pencil | Android tablet + stylus | Desktop mouse | Touchscreen laptop / phone |
| --- | --- | --- | --- | --- |
| Pen latency (G1) | required | required | n/a (mouse, report only) | n/a |
| Pressure sensitivity curve | required | required (if the stylus reports it) | n/a | n/a |
| Palm rejection (G10) | required | required | n/a | finger-only: report |
| Multi-touch pan/zoom, pinch (G11) | required | required | wheel/trackpad | required |
| Touchscreen navigation of library and toolbars (44 px targets) | required | required | n/a | required |
| Offline editing (airplane mode), then reconnect | required | required | required | required |
| Browser refresh mid-session | required | required | required | required |
| Tab/browser closed during save (G5) | required | required | required | required |
| Interrupted save: network drop, storage full, OS suspend | required | required | required | required |
| Large document (G7, G8) | required | required | required | required (low-end phone for G8) |
| Safari/iOS storage eviction behaviour and `persist()` outcome | required (installed PWA and in-browser) | Chrome behaviour | n/a | n/a |
| Dark/light themes legibility with paper colours | required | required | required | required |
| Keyboard-only use of non-drawing controls | n/a | n/a | required | n/a |

Result recording template per cell: device, OS, browser, build, scenario, measured value or pass/fail, evidence (trace/screenshot/video), tester, date. A missing cell is reported as "not tested", never as a pass.

## 5. Exit criteria

1. A written report with every G1 to G15 result and the device matrix filled in (or explicit "not tested").
2. A go/no-go recommendation per spike, a recommendation on the whiteboard engine (Excalidraw or fallback), and a list of surprises that change the proposal.
3. ASA re-assessment if any budget was missed; ARA review of any design change the prototype forces.
4. CRA review of the prototype code only for what is carried forward as a reference; the prototype branch itself is never merged.
5. Your explicit approval is required before Phase 3. A successful desktop-only result **cannot** release Phase 3.

## 6. Measurements deliberately not in Phase 2

Per `sync-spec.md` section 9, GATEs that need a database or object storage are **Phase 5 pre-merge GATEs** unless you authorize an isolated throwaway Neon branch and test bucket. Phase 2 must not touch either.
