# ADR 2: Service worker and caching architecture for V2

Status: **APPROVED: owner (in principle, 2026-12-09) and Codex (design, after the cache-prefix edit); ARA APPROVED WITH CHANGES.** This is design approval only. Shell-only caching is the approved direction. Until this ADR is finally approved and shipped, the 2026-12-06 no-cache decision stands and the UI must not claim more than "an already-loaded tab" (ASA condition 3). Design acceptance is not implementation, and neither is verified evidence.
Would supersede, if approved and only in the scope below: `docs/decisions.md` 2026-12-06 ("hand-written service worker with **no fetch handler and no cache**").

## Context (verified on `origin/feat/notifications`, not on `main`)

- `public/sw.js` has **no fetch handler and no cache**. It handles push and notification taps, holds one small value (a pseudonymous account fingerprint in IndexedDB `college-hub-push`), never takes over a tab on its own (no skip-waiting, no clients.claim), and says how to retire itself. Registration is in `src/pwa/register.ts`. A manifest exists. There is no `vite-plugin-pwa`.
- Therefore the app cannot start offline from a cold launch. "Offline" today means an already-loaded tab (or whatever the HTTP cache happens to hold).
- The API sets `no-store` on `/api`; the SPA has no CSP (risk 14). Hosting is Vercel (headers possible via configuration) and a GitHub Pages demo (no custom headers, no API).
- V2 wants to open the editor and local documents offline. That needs the **application shell** (HTML, JS, CSS, fonts, the editor chunks, PDF.js worker) available without a network. It does not need any private data cached by the worker, because documents live in IndexedDB under ADR 1.

## Decision (proposed)

1. **If approved, add an application-shell cache only.** The worker caches versioned, immutable, public build assets (hashed JS/CSS/worker/font/icon files and the HTML shell). It **never caches** `/api/*`, any response with credentials or `Set-Cookie`, signed asset URLs, user documents or PDFs, and never stores a response keyed on a user. **No private authenticated response is ever cached by the service worker.** Document and asset bytes live only in the owner's IndexedDB (ADR 1).
2. **Narrow fetch handler.** Handle only same-origin `GET` requests for the allowlisted public build assets and navigation requests for the shell. Everything else (all methods other than GET, `/api`, cross-origin, `Range`, anything with an `Authorization` header) is passed through untouched with no `respondWith`.
3. **Versioning and cache ownership.** **Every College Hub shell cache is named `college-hub-shell-<buildId>`; the fixed prefix `college-hub-shell-` identifies caches this app owns.** Cache Storage is shared by every app on the same origin (for example other project sites served from the same host), so **no cleanup path may enumerate and delete caches without that prefix.** The precache list is generated at build time from the Vite manifest. A build id mismatch discards older `college-hub-shell-*` caches on `activate`, and only those. Never reuse a cache name across builds.
4. **Update lifecycle (keeps the existing safety property).** No skip-waiting and no clients.claim: a new worker waits until old tabs close, so a tab with unsaved edits is never changed under the student. The page shows a non-blocking "Update available" notice with an explicit **Reload when ready** action that is disabled or warns while any lane has unsynced changes.
5. **Staleness and skew.** A cached old shell may talk to a newer API. The `features` list and strict schemas (V1 and `sync-spec.md`) already make old clients degrade safely; a newer-schema document opens read-only with "update the app". The shell reads a build id and the API **will report** (new work, not existing) a minimum supported client; below it, the app shows "Update required" and blocks writes rather than corrupting data.
6. **Authentication boundary.** The cached shell contains no user data and no tokens. Signing out, session expiry and account switching do not need to touch the shell cache; they do trigger ADR 1's wipe of IndexedDB. The worker's existing account fingerprint (push only) is cleared at sign-out as today and is unrelated to documents.
7. **Recovery from a broken worker.** (a) A kill switch: the worker checks a tiny `no-store` `/sw-status` file at activation and on navigation (network, not cache) and, when it says `disabled`, unregisters itself and deletes **only the caches whose names start with `college-hub-shell-`** (**a failed, offline or malformed `/sw-status` response is treated as "enabled"**, never as disabled); (b) a documented emergency path: publish a `sw.js` that calls `registration.unregister()` and deletes **only `college-hub-shell-*` caches**, plus `Cache-Control: no-cache` on `sw.js` and the manifest on Vercel (already the practice); (c) the shell handler **falls back to the network** on any cache error, never to a blank page; (d) the page registers with an update check on load so a fix reaches users without manual steps.
8. **Compatibility with notifications.** One worker, one scope; the push handlers are unchanged. The fetch handler is additive and cannot affect push. A single registration (`src/pwa/register.ts`), a single version. Notifications' rule that previews and the Pages demo never dispatch is unchanged. **The Pages demo and previews do not register the caching worker** (different origin path, no API).
9. **UI honesty.** Until this ADR is approved and shipped, offline means "already-loaded tab" and the UI must not claim more. After shipping, "available offline" is shown only when the shell and the editor chunk are verifiably cached on that device.
10. **Not in scope:** caching PDFs or documents in Cache Storage; background sync; periodic sync. Revisit separately.

## Verification: can the shell and local documents support offline notebooks under the trusted-device policy?

Required chain for "open a notebook with no connection, from a cold start":

| # | Link | Status |
| --- | --- | --- |
| 1 | The shell and the editor chunk are cached on that device (ADR 2, decision 1 and 3; editor chunk precached lazily on first use) | **Design only. Not built.** Unverified on devices (iOS cache eviction). |
| 2 | The notebook's synced data is in the owner's IndexedDB (ADR 1) | Possible **only on a trusted device**: on an untrusted device synced data exists only while the session is live. **Therefore offline cold-start notebook access is a trusted-device capability, and the UI must say so.** |
| 3 | The app can start without the network and know who the last owner was | **Narrower than first stated.** `useAuthStore` persists `account` in `localStorage` (`college-hub.auth`), **but `signOut`, `endedOnServer` and `sessionEnded` all set it to null, and the engine calls `sessionEnded` on any 401**; after an explicit sign-out or an observed session end there is no remembered owner. A **V2-owned trusted-device owner marker** (ADR 1, decision 4) is therefore required, and offline cold start after sign-out or an observed session end is **explicitly not provided** (no offline sign-in; synced data is hidden, not removed, until that owner signs in). **Gap (verified in `src/sync/SyncGate.tsx`):** for accounts, V1's load requires the network; offline with nothing on the device, `AccountLoading` shows the "You're offline" recovery card and renders no pages. A **V2 offline-open path independent of the V1 account load** is required: on a trusted device with local V2 data, the Library and editor open while the V1 academic pages show their offline state. This is new design work (Phase 3/5), not something V1 already does. |
| 4 | No server call is needed to open a local document | Required by design: opening and editing are local; only sync needs the session. The offline owner binding must not call `/api/auth/me` to start. |
| 5 | The session cannot be verified offline | **Accepted and disclosed (ADR 1):** offline, the app trusts the locally recorded trusted-device owner on a trusted device that has not signed out; on an untrusted device synced working copies exist only while the session is live and are not opened offline without a live tab. The local data is readable by anyone with the device either way. |
| 6 | Shell update does not strand the user | Controlled activation (no skip-waiting) plus the minimum-client check; **must be tested** by deploying a broken worker to a preview. [P] |

Conclusion: the architecture **can** support offline notebook access on trusted devices, **provided** links 1, 3 and 4 are built and verified on physical devices. Nothing in the current codebase (main or notifications) provides it today, and link 3 is a concrete gap, recorded in `traceability.md`. Untrusted devices get no offline cold start by design. [D]

## Alternatives considered

| Option | Verdict |
| --- | --- |
| Keep the no-cache worker (status quo) | Honest and simplest. Offline = loaded tab only. **Fallback if not approved.** |
| Workbox / `vite-plugin-pwa` | Convenient precaching but adds a dependency and generated worker code that must be audited against the no-private-data rule; hand-written precache (a few dozen lines) is small enough. Not adopted without separate approval. |
| Cache `GET /api/docs` for offline reads | **Rejected.** Private authenticated responses must not be cached by the worker; IndexedDB under ADR 1 is the single local store, with owner scoping and a wipe. |
| Network-first with offline fallback for navigations only | Possible lighter variant: no precache, cache the shell only after a successful load. Less reliable on first offline launch. Acceptable if precaching proves heavy. |

## Risks and verification

- A broken worker can strand users on a stale shell. Mitigated by the kill switch, network fallback, no skip-waiting (so no mid-session breakage) and a build-id minimum-version check. **Must be tested by deliberately deploying a broken worker to a preview and recovering.** [P]
- Cache growth from editor/PDF chunks: measured against the bundle budget; the editor chunk must not enter the dashboard precache unless the student opens V2 (lazy precache on first use). [P]
- iOS/Safari service worker and cache eviction behaviour differs; storage may be evicted. [D]
- Update flow and unsynced-edit protection need device testing on installed and non-installed iOS and Android.
- A GitHub Pages subpath makes scope handling different; the demo does not register this worker.

## Verification of the prefix rule

The test must check **each outcome separately**, with an unrelated cache name present in the same origin: (1) normal activation preserves the current build's `college-hub-shell-*` cache and the unrelated cache, and removes only older `college-hub-shell-*` caches; (2) the kill switch / disabling the worker removes **every** `college-hub-shell-*` cache and preserves the unrelated one; (3) the emergency worker behaves as (2). [P]

## Rollout note

The first rollout from the push-only worker to the caching worker takes effect only after all tabs are closed (no skip-waiting). The "available offline" indicator must read the cache itself, not assume it.

## Approval

| Reviewer | Status |
| --- | --- |
| ASA condition 3 | Open until approved |
| ARA review of this ADR | **APPROVED WITH CHANGES** against commit `d312023` (2026-12-09): one text fix (SF1, applied above, not re-reviewed). |
| Codex review (owner-coordinated) | Narrow change requested (cache prefix, decisions 3 and 7), applied. **ADR 2 approved by Codex (design) after the edit.** |
| Owner | **Approved in principle (2026-12-09); final approval pending independent review** |
