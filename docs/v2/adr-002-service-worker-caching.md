# ADR 2: Service worker and caching architecture for V2

Status: **PROPOSED. Not approved. Not reviewed by ARA.** Required before any caching service worker or app-shell cache is added (ASA condition 3). Until approved, the 2026-12-06 decision stands.
Would supersede, if approved and only in the scope below: `docs/decisions.md` 2026-12-06 ("hand-written service worker with **no fetch handler and no cache**").

## Context (verified on `origin/feat/notifications`, not on `main`)

- `public/sw.js` has **no fetch handler and no cache**. It handles push and notification taps, holds one small value (a pseudonymous account fingerprint in IndexedDB `college-hub-push`), never takes over a tab on its own (no skip-waiting, no clients.claim), and says how to retire itself. Registration is in `src/pwa/register.ts`. A manifest exists. There is no `vite-plugin-pwa`.
- Therefore the app cannot start offline from a cold launch. "Offline" today means an already-loaded tab (or whatever the HTTP cache happens to hold).
- The API sets `no-store` on `/api`; the SPA has no CSP (risk 14). Hosting is Vercel (headers possible via configuration) and a GitHub Pages demo (no custom headers, no API).
- V2 wants to open the editor and local documents offline. That needs the **application shell** (HTML, JS, CSS, fonts, the editor chunks, PDF.js worker) available without a network. It does not need any private data cached by the worker, because documents live in IndexedDB under ADR 1.

## Decision (proposed)

1. **If approved, add an application-shell cache only.** The worker caches versioned, immutable, public build assets (hashed JS/CSS/worker/font/icon files and the HTML shell). It **never caches** `/api/*`, any response with credentials or `Set-Cookie`, signed asset URLs, user documents or PDFs, and never stores a response keyed on a user. **No private authenticated response is ever cached by the service worker.** Document and asset bytes live only in the owner's IndexedDB (ADR 1).
2. **Narrow fetch handler.** Handle only same-origin `GET` requests for the allowlisted public build assets and navigation requests for the shell. Everything else (all methods other than GET, `/api`, cross-origin, `Range`, anything with an `Authorization` header) is passed through untouched with no `respondWith`.
3. **Versioning.** Cache name includes the build id. Precache list generated at build time from the Vite manifest. A build id mismatch discards the older cache on `activate`. Never reuse a cache name across builds.
4. **Update lifecycle (keeps the existing safety property).** No skip-waiting and no clients.claim: a new worker waits until old tabs close, so a tab with unsaved edits is never changed under the student. The page shows a non-blocking "Update available" notice with an explicit **Reload when ready** action that is disabled or warns while any lane has unsynced changes.
5. **Staleness and skew.** A cached old shell may talk to a newer API. The `features` list and strict schemas (V1 and `sync-spec.md`) already make old clients degrade safely; a newer-schema document opens read-only with "update the app". The shell reads a build id and the API reports a minimum supported client; below it, the app shows "Update required" and blocks writes rather than corrupting data.
6. **Authentication boundary.** The cached shell contains no user data and no tokens. Signing out, session expiry and account switching do not need to touch the shell cache; they do trigger ADR 1's wipe of IndexedDB. The worker's existing account fingerprint (push only) is cleared at sign-out as today and is unrelated to documents.
7. **Recovery from a broken worker.** (a) A kill switch: the worker checks a tiny `no-store` `/sw-status` file at activation and on navigation (network, not cache) and, when it says `disabled`, unregisters itself and deletes all caches; (b) a documented emergency path: publish a `sw.js` that calls `registration.unregister()` and clears caches, plus `Cache-Control: no-cache` on `sw.js` and the manifest on Vercel (already the practice); (c) the shell handler **falls back to the network** on any cache error, never to a blank page; (d) the page registers with an update check on load so a fix reaches users without manual steps.
8. **Compatibility with notifications.** One worker, one scope; the push handlers are unchanged. The fetch handler is additive and cannot affect push. A single registration (`src/pwa/register.ts`), a single version. Notifications' rule that previews and the Pages demo never dispatch is unchanged. **The Pages demo and previews do not register the caching worker** (different origin path, no API).
9. **UI honesty.** Until this ADR is approved and shipped, offline means "already-loaded tab" and the UI must not claim more. After shipping, "available offline" is shown only when the shell and the editor chunk are verifiably cached on that device.
10. **Not in scope:** caching PDFs or documents in Cache Storage; background sync; periodic sync. Revisit separately.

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

## Approval

| Reviewer | Status |
| --- | --- |
| ASA condition 3 | Open until approved |
| ARA review of this ADR | **Not run** |
| Owner | **Pending** |
