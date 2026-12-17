# Phase 2 interim report 1: Notebook and Whiteboard spike (desktop, headless, synthetic data)

Status: **INTERIM. Not a go/no-go.** Phase 2 was approved to start by the owner on 2026-12-09. Everything below was measured on one Windows desktop in **headless Edge 158 with CDP-synthesized input**. **None of it is a device result.** No physical device (iPad + Apple Pencil, Android tablet + stylus, touch laptop/phone) has been tested, so G1, G2, G3, G5, G7 to G11 and G15 remain **not tested on devices**. Phase 3 stays blocked until the device matrix is filled and you approve.

Prototype: branch `proto/v2-spike`, commit `b7be881`, cut from `main` `c3c0323` (the merge of release 1.10.1). **Local only: not pushed, no PR.** Route `#/proto` (development builds only). Synthetic data, local IndexedDB only.

## 1. What was built
- **Notebook:** paginated canvas (paper, committed ink and live-stroke layers), Pointer Events with coalesced events, `perfect-freehand` outlines, pen (pressure), highlighter (multiply blend), stroke eraser, undo and redo (operation based), page add/navigate, six paper templates kept separate from ink, stylus-only mode, per-page save in one IndexedDB transaction with an outbox entry, recovery after reload, failure drill with Export, metrics recorder and JSON report, 1000-stroke benchmark.
- **Whiteboard:** Excalidraw 0.18.1 behind a dynamic import, scene stored in our versioned envelope in our own IndexedDB, synthetic-shape stress buttons.
- **Not built yet:** S7 sync-protocol simulation (in-memory fake server) and S8 account/wipe simulation (specified in `phase2-prototype.md`), lasso/transform, PDF spike (S6), custom infinite-canvas spike (S4: Excalidraw's own pan/zoom is what ran).

## 2. Checks that ran (all passed)
- **Unit and component tests (17):** model (undo/redo, erase as one step, hit-test, simplify, encoding with schema version and refusal of an unknown schema, paper independent of ink), persistence (page + outbox atomic, aborted write leaves neither, last completed save survives a refused one, page order, whiteboard envelope), and the Notebook flow (opens, says "Saved on this device" only after the store has it, never while the transaction is still running, shows "Local save failed" with Export, restores after reopening). Full branch suite: 657 passed, 7 skipped.
- **Real-browser driver, 19 of 19** (`scripts/proto-drive.cjs`, headless Edge over CDP): mouse stroke, second stroke, undo/redo, stroke eraser and its undo, pen stroke with changing pressure, add page, stylus-only ignoring touch and touch drawing when off, refused write shows Local save failed + Export and recovers, **full reload restores pages and ink** (4393 pixels before and after), benchmark, whiteboard loads on demand, 500 synthetic shapes added and saved, **whiteboard scene back after a reload**.
- **Defects the tests found and I fixed in the prototype:** (1) pages added but never drawn on were not restored after a reload (the page list in the meta record was ignored); (2) the whiteboard's "debounce" never fired because the engine reports every pointer move, so nothing saved; now only an element change schedules a save, and the timer is not pushed back. Both are useful for the real design: **the meta record is the authority for page order, and a save must not depend on a quiet period.**

## 3. Measurements (headless desktop; NOT device results)
| Item | Result | Budget (proposed) | Read as |
| --- | --- | --- | --- |
| G1 input to first paint (synthetic mouse/pen) | n=135, p50 16 ms, p95 31 ms, max 34 ms | p95 ≤ 50 ms | Measured from the event's timestamp to the next frame start. Synthetic events, no real display, no stylus. **Not G1.** |
| G2 frame time while inking | p50 16.7 ms, p95 18.1 ms | p95 ≤ 16.7 ms on devices | Roughly one vsync; headless. **Not a device result.** |
| G3 long tasks during a session | 4 (includes the benchmark run) | 0 during a stroke | **Not attributable per stroke yet**; needs a per-stroke counter. |
| G4 local save of one page | p50 6.9 ms, p95 19 ms (small pages); a dense 80,000-point page p50 19 ms | p95 ≤ 100 ms | Within budget on this machine. |
| Full redraw of 1000 strokes × 80 points | first (builds outlines) 66 ms; cached p50 0.7 ms, p95 0.9 ms | n/a | Cached outlines make repaint cheap; the first paint of a dense page is the cost. |
| Stroke-eraser hit test over 1000 strokes | p50 1.1 ms, p95 1.5 ms | n/a | Brute force is fine at this size; no spatial index needed yet. |
| Encoded size | 16.8 bytes per point as JSON; 80,000-point page = 1.34 MB JSON, **466 KB gzip** | compressed page cap 512 KiB (`sync-spec.md`) | **A very dense page nearly fills the 512 KiB cap.** The JSON form is wasteful; a quantised binary form (about 5 bytes per point before compression) should be tried before Phase 3. Real notebooks are far less dense; real densities are unmeasured. |
| Whiteboard, 500 added shapes | conversion 5.5 ms, update to two frames 32 ms, idle frame p95 18 ms | G9 is 5,000 elements at ≥ 30 fps | Only 500 measured in the recorded run; **5,000 not recorded**. |
| Production bundle, all JS chunks, gzip (G12) | `main` `c3c0323`: **186,791 bytes**; prototype branch: **186,793 bytes**; raw JS identical (607,410) | no growth | **G12 passes**: the +2 bytes are chunk-name hash noise. |
| Whiteboard lazy chunk (static closure) | JS 1.38 MB raw / **388 KB gzip**, CSS 250 KB raw / **105 KB gzip**; plus 150 further on-demand chunks (locales, diagram types) | no numeric budget set yet | Loads only when the whiteboard opens. **A budget needs your decision.** |
| Network | whiteboard session contacted only the local dev server (no CDN, no API) in development | assets self-hosted | In **development**; a production build of the engine's asset paths was not exercised. |

## 4. E6 conditions: evidence
| # | Condition | Evidence |
| --- | --- | --- |
| 1 | Branch never merged, no ready-for-review PR | Branch is local only (`git ls-remote` shows no remote branch); no PR exists. |
| 2 | No `package.json` or lockfile change on `main` | Dependencies exist only on the branch; `main` untouched (PRs #29, #28, #31 predate it). |
| 3 | No V1 source edits on `main`; `src/main.tsx` hook on the branch only | The only changed V1 file is `src/main.tsx`, on the branch. |
| 4 | Dev-only route with a build-exclusion test | `tests/proto-exclusion.test.ts` builds into a temp folder and asserts no marker string, no `excalidraw`, no `perfect-freehand`, no prototype file names: passes. |
| 5 | Cut from a recorded `main` SHA | `c3c0323`. |
| 6 | G12 baseline pinned to that SHA | Measured above, 186,791 vs 186,793 bytes. **Re-measure at Phase 3 entry.** |
| 7 | E6 binding for Phase 3, `main` changes, migrations, API, release classification | Unchanged; nothing here touches them. |
| 8 | No production domain, real API or Neon | Local dev server on `127.0.0.1` only; the session made no network call beyond it. |

## 5. What this does and does not establish
- It shows the architecture is **coherent and buildable**: the layered canvas, operation-based undo, atomic page-plus-outbox save, honest status, recovery after reload, and the lazy Excalidraw embed all work end to end in a real browser, with no dashboard bundle growth.
- It does **not** show stylus latency, pressure feel, palm rejection, multi-touch, iOS/iPadOS eviction, kill-tab durability (G5 needs real kills, 100 trials per device), 200-page PDF memory (G8, S6 not built), or 5,000-element whiteboard performance (G9). Those need devices.
- **How to run it on your devices** (nothing is hosted): from `C:\Users\User\AppData\Local\Temp\wt-proto` run `npm run dev -- --host` and open `http://<your-PC-LAN-address>:5173/#/proto` on the tablet (same network). Use "Run benchmark", "Storage + persist", draw, and download the report from the report tab; fill `phase2-prototype.md` section 4. This serves a development build on your LAN, not the internet.

## 6. Open items before a go/no-go
1. Device matrix results (section 5 of this report; `phase2-prototype.md` section 4).
2. S7 and S8 simulations (sync protocol and account/wipe), to be built next; they are what `sync-spec.md` revisions 4 to 8 depend on.
3. S6 PDF spike, G5 kill-tab trials, G9 at 5,000 elements.
4. Density and encoding: try a quantised binary stroke form; measure real page densities from device sessions.
5. Whiteboard chunk budget decision; Excalidraw gate list items not yet checked: theming depth to College Hub tokens, keyboard/focus, transitive licences and `npm audit` (the install reported a deprecated transitive package; not yet reviewed).
6. E5 is still open (PR #26 unmerged); E7's hosting plan is the LAN procedure above.
