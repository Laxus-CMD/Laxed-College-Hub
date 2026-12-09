# ADR 1: Signed-in document persistence on local devices

Status: **APPROVED IN PRINCIPLE by the owner (2026-12-09), pending final independent review.** Not yet accepted: ARA verdict against the final revision and Codex review are outstanding. Design acceptance is not implementation, and neither is verified evidence. No code may store signed-in V2 documents on a device until this ADR is finally approved (ASA condition 2). Depends on `sync-spec.md` section 8 (revision 8).
Supersedes, **for V2 documents only**: `docs/decisions.md` 2026-11-22 ("account data is never written to the browser") and 2026-11-23 (only unconfirmed differences are kept). V1 academic data is unchanged.

## Context

- V1 keeps a signed-in student's data off the device (shared and library computers), except the unconfirmed difference, per account and tab, deleted on confirmation (`src/sync/pending.ts`). Guests keep everything in `localStorage`.
- V2 documents are large, handwritten and valuable. Students must be able to edit them offline, and a flaky connection must never destroy work. That requires a full local working copy, which V1's rule forbids.
- The server cannot reach into a browser. Server-side session expiry and sign-out can happen with no page running.
- `useAuthStore.signOut`, `endedOnServer` and `sessionEnded` currently only clear auth state; none wipes storage. V1's engine deliberately keeps unsynced changes after an ended session so signing in again recovers them.

## Decision

1. **Per-owner storage.** One IndexedDB database per owner: `college-hub-docs-<ownerId>`, and `guest` for guests. Every record lives inside its owner's database, so the app can never mix owners and a wipe is one `deleteDatabase`. **This is organization, not a security boundary** (see Limitations).
2. **Two classes of local data.** *Synced* (clean, reproducible from the server) and *unsynced* (dirty pages, outbox). The classes get different rules below.
3. **Untrusted device is the default.** On a device the student has not marked, the working copy exists only while the session is live, plus parked unsynced data. At the next load with no valid session (confirmed by `/api/auth/me`, never by a lone 401) synced data is removed.
4. **Trusted device is an explicit, per-device opt-in** ("This is my own device"), never defaulted and never inferred (for example from a long session). It keeps synced data across sign-out until the student chooses "Remove from this device". It is an assertion the app cannot verify; the UI says what it means in plain words. **The trusted-device owner is recorded in a V2-owned persisted marker (the owner id and email, kept in `localStorage` outside the per-owner database so it is readable while signed out), not derived from `useAuthStore.account`**, which every sign-out and every observed session end clears. While signed out, a trusted device's synced documents are **hidden until that owner signs in again**, the same rule as parked data. Because there is no offline sign-in, **offline cold start is provided only for a student who has not signed out and whose session end has not been observed; after an explicit sign-out or an observed session end there is no offline access to documents** (they are hidden, not removed).
5. **Unsynced data is never silently destroyed.** It is parked: kept in the owner's database, hidden until the same account signs in, bounded in size and age with an expiry warning. The sign-in page shows no document titles, only that unsynced changes exist for an account named by email (as in V1), and offers sign in, export, or explicit deletion.
6. **One exit path.** A single `endLocalSession(reason)` is called from explicit sign-out, server-ended session, session expiry detected at load, and account switching. Explicit sign-out shows one confirmation that aggregates **both** lanes (V1 engine and documents) and offers Export.
7. **Wipe procedure.** Copy, verify, delete: if parked data cannot be written, the wipe does not proceed and the failure is shown. Exclusive Web Lock `chdocs:<owner>`, a BroadcastChannel signal (`storage` event fallback), tabs close connections on `onversionchange`, then `deleteDatabase`. `onblocked` and failures are retried and **reported, never assumed done**.
8. **Account switching.** Every local write first checks the owner binding. On mismatch the tab stops editing, flushes dirty pages into the original owner's parked database, then rebinds. Account A's pages are never written while B is signed in.
9. **Single writer.** Web Lock per document; a second tab is read-only. Fallback lease via `localStorage` heartbeat; with neither, a single-tab warning.
10. **Storage requests.** After a meaningful action the app asks `navigator.storage.persist()`, monitors `navigator.storage.estimate()`, warns before quota, and on a failed write keeps the page dirty and visible with **Export** as the primary action.
11. **No encryption claim.** Encryption at rest is not part of this decision (see Alternatives).

## Hidden versus physically removed (parked documents)

Three different states must never be conflated in the product or in documentation:

| State | What it is | What protects the data | What it does **not** protect against |
| --- | --- | --- | --- |
| **Hidden by the app** | Parked unsynced pages stay in the owner's IndexedDB; the app does not list or open them unless that owner is signed in. | Nothing but application logic. | Devtools, `indexedDB.databases()`, same-origin scripts, extensions, anyone using the browser profile. Hiding is not access control. |
| **Removed through the app** | `deleteDatabase` of that owner's database (synced data on wipe; unsynced data only by the student's explicit choice). | The browser drops the database. | Offline or not-running devices (it cannot happen until the app runs), a blocked deletion (`onblocked`, retried and reported), disk remanence or profile/OS backups and sync outside the app's control. We make **no** forensic-erasure claim. |
| **Exported** | A file the student saved. | Nothing from us. | Anything. |

Consequences:

- A synced-data wipe is a real removal. Parked unsynced data is **hidden, not protected**, until the student explicitly deletes it or signs in and syncs it.
- **No automatic deletion of unsynced work**, including by age. Auto-deleting a student's only copy would be silent destruction, and the app often cannot warn a student who never returns. The age bound therefore only produces an expiry **warning** shown to the owning account (when they next sign in) and a prominent notice in the sign-in page's parked-data panel; it does not delete.
- This is an explicit trade-off the owner accepts: indefinite residual exposure of unsynced documents on a device the student never returns to, in exchange for never destroying work silently. The alternative (age-based physical deletion after a warning the student may never see) is available as a later owner decision and is **not** adopted.

## Residual privacy risk on shared devices (accepted, to be disclosed)

1. After a session expires (server-side, idle, revoked, account disabled), nothing runs on the device. Synced data on an **untrusted** device stays on disk until the app next runs and `/api/auth/me` confirms there is no session. Parked unsynced documents remain after that, hidden but readable by the next user of the browser profile or via devtools.
2. On a **trusted** device (opt-in), synced data deliberately stays across sign-out until "Remove from this device". A device wrongly marked trusted (a shared computer, a lost device) exposes the student's whole local library. The app cannot verify trust; the opt-in screen says so in plain words and offers removal.
3. The sign-in page's parked-data panel names the account by email (as V1 does) and no document titles. The email is itself visible to the next user.
4. Per-owner IndexedDB databases and the absence of encryption mean none of the above is mitigated technically; the mitigations are procedural (opt-in, honest copy, explicit removal, export) and must not be described as security.
5. A server "sign out everywhere", an admin disabling an account, or account deletion cannot reach local data on offline or inactive devices.

## Honest limitations (must appear in user-facing and operator documentation)

- **The server cannot remotely guarantee deletion of browser-local data** when the device is offline or no page is running. Session expiry, an admin disabling an account or a "sign out everywhere" ends the server session but cannot touch local data until the app next runs on that device.
- **Per-owner IndexedDB databases do not protect against other people using the same browser profile, scripts running on the same origin, extensions, or devtools.** Naming a database after an owner stops the app mixing owners; it is not access control. `indexedDB.databases()` lists them.
- **Parked unsynced data is readable by the next user of the browser profile** with the same limitation. It is the same property V1's pending store has, with richer content (handwriting).
- On an untrusted device, an expired session while offline costs the student their synced offline notebooks until they sign in again. Offline accounts are therefore opt-in per device by design. Unsynced work is kept.
- **Offline authentication is not provided.** The app cannot verify a student offline. The local copy is readable by anyone with the device; "locking" it would be theatre without a local secret (see Alternatives). Sync, however, always requires the session.
- **Browser eviction:** storage can be evicted. Safari and iOS/iPadOS may clear script-written storage for sites not installed to the home screen after a period without use (I recall roughly seven days; **verify against current WebKit documentation and test on devices**), and persistence may be refused. Browser storage is never described as a backup. Export and the server copy are the backup story. [D]
- Anything the student exports to disk, or that browser profile sync copies elsewhere, is outside the app's control.

## Alternatives considered

| Option | Verdict |
| --- | --- |
| Keep V1's rule (never persist account data); offline for guests only | Safe but defeats offline editing for accounts. Remains the fallback if this ADR is not approved. |
| Always persist for signed-in users | Rejected: shared and library computers are a stated V1 concern. |
| Encrypt local data with a key derived from the session or a server secret | Rejected for now. A key the page can derive, the next same-origin script can derive; a key held server-side is unavailable offline; a passphrase-derived key (Web Crypto PBKDF2/AES-GCM) is feasible but adds recovery burden (lost passphrase = lost work), performance cost on large pages, and is still bypassable by a malicious same-origin script. **Feasibility is real, value is limited; evaluate as an optional later feature**, not a security claim now. [P][U] |
| Single shared IndexedDB with owner-prefixed keys | Rejected: cross-account collisions (content-addressed assets), harder wipe. |
| localStorage for documents | Rejected: quota and synchronous cost. (Parked small metadata may still use it, as V1 pending does.) |

## Consequences

- Needs `endLocalSession`, an owner-binding check, Web Locks usage, a wipe with failure handling, and a sign-in-page parked-data screen. V1's three separate auth setters must converge on one path (Phase 5.7).
- Product consequence (owner decision recorded here): untrusted-device offline notebooks end when the session ends.
- Adds a user-facing privacy section; the Pages demo is guest-only.
- Verification: the S8 simulation (two tabs, account switch, expired session, blocked `deleteDatabase`) and a test that no state is shown as "Saved on this device" before the IndexedDB transaction completes.

## Approval

| Reviewer | Status |
| --- | --- |
| ASA condition 2 | Open until approved |
| ARA review of this ADR | **APPROVED** against commit `d312023` (2026-12-09). The trusted-device owner marker sentence above was added afterwards in response to ARA's SF1 and is not re-reviewed. |
| Owner | **Approved in principle (2026-12-09); final approval pending independent review** |
