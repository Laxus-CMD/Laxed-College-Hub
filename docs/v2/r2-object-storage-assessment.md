# V2 object storage: Cloudflare R2 feasibility and cost assessment

Status: **DRAFT. Not approved. Nothing has been provisioned, no account created, no billing enabled.**
Sources: Cloudflare R2 documentation pages read on 2026-12-09 (dateModified 2026-11-12 to 2026-12-08). Every figure below is from those pages unless marked **unverified**. Re-check before any decision; pricing is changing.

## 1. Verified facts

| Topic | Fact | Source |
| --- | --- | --- |
| Free tier (Standard only) | 10 GB-month storage, 1 million Class A and 10 million Class B requests per month. Not available for Infrequent Access. | developers.cloudflare.com/r2/pricing/ |
| Standard price | $0.015 per GB-month now; **announced $0.0185**: from the start for pay-as-you-go subscriptions begun on or after 2027-01-01, and from 2027-03-15 for those begun earlier. Storage is billed on the average of daily peaks over 30 days. | /r2/pricing/ (links a changelog post dated 2026-12-08 that I did not read) |
| Operations | Class A $4.50 per million, Class B $0.36 per million. Class A includes PutObject, ListObjects, CreateMultipartUpload, UploadPart, CompleteMultipartUpload; Class B includes GetObject and HeadObject. **DeleteObject and AbortMultipartUpload are free.** | /r2/pricing/ |
| Egress | Free for all storage classes through the Workers API, S3 API and r2.dev. Custom-domain egress terms are not stated on the pages I read. | /r2/pricing/ |
| Object limits | Object up to 5 TiB. Single PUT about 5 GiB (the page is inconsistent between 5 GiB and 4.995 GiB). Multipart: parts 5 MiB to 5 GiB, up to 10,000 parts. More than one write per second to the same key can return 429. | /r2/platform/limits/, /r2/objects/upload-objects/ |
| Presigned URLs | GET, HEAD, PUT, DELETE (no POST). Expiry 1 second to 7 days. Generated locally with SigV4. A signed Content-Type that differs at upload fails with 403. **Only on the S3 API domain, not on custom domains.** | /r2/api/s3/presigned-urls/ |
| CORS | Per-bucket JSON rules (origins, methods, headers, expose headers, max age). Changes can take up to 30 seconds. An expired presigned URL returns 403 without CORS headers, so the browser reports a generic network/CORS error. | /r2/buckets/cors/ |
| Lifecycle | Rules can abort incomplete multipart uploads after N days (a default 7-day rule exists) and expire objects by age or prefix. Up to 1,000 rules. Removal typically within 24 hours. | /r2/buckets/object-lifecycles/ |
| Monitoring | Dashboard metrics per bucket and a GraphQL Analytics API for operations, storage and bandwidth, 31-day query range. | /r2/platform/metrics-analytics/ |
| Billing policy | Usage-based services, R2 included, may be preauthorized on the card on file. **If payment fails, R2 buckets return errors, and data may be deleted if payment is not fixed within 30 days.** | /billing/understand/billing-policy/ |

## 2. Not found on official pages (unverified)

1. **Whether a payment method is required to enable R2 or use the free tier.** Not stated on the pages read. Must be answered from the dashboard or Cloudflare support before any decision.
2. **Any spending cap, hard limit, budget or billing alert for R2.** None found. The only hard stop found is suspension after a failed payment. The "event notifications" feature is for object events, not billing.
3. **Whether Content-Length or checksum headers can be signed into a presigned PUT.** Not stated. Do not design on the assumption that a presigned PUT enforces size. Also unverified: ETag-conditional copy, and `response-content-disposition` / `response-content-type` overrides on presigned GET.
4. Custom-domain egress pricing and the 2026-12-08 changelog post.

## 3. Assessment against the "zero additional monthly spending" target

- **Free allowance is large relative to a pilot.** 10 GB-month and 1 million writes cover a pilot of a few dozen students if each holds a few hundred MB of PDFs. This is arithmetic on the free tier, not a prediction of student behaviour; PDF sizes are unmeasured.
- **There is no platform spending cap I could find, so "zero spend" can only be enforced by the application**, never by Cloudflare. If the free tier is exceeded the bill grows silently until someone looks.
- **A payment method is probably required** (the billing policy talks about the card on file; unverified for R2 specifically). That means "zero planned spend", not "zero billing relationship". It needs your explicit decision.
- **Price rises in 2027.** Storage is 23 per cent higher ($0.0185 against $0.015). Immaterial inside the free tier, material only beyond it.
- **A failed payment can mean errors and eventual deletion within 30 days.** For student work this is a data-loss risk that the local-first design must tolerate: R2 is never the only copy. Reaffirms the rule that browser and server copies together, plus export, are the backup story.
- **Egress is free, which suits PDF viewing.**

**Conclusion: R2 is technically a good fit and likely free for a pilot, conditional on (a) your approval of a billing account, (b) application-enforced quotas, and (c) verifying items 1 to 3 in section 2.** I do not recommend activation until those are answered. [U]

## 4. Proposed integration (design only)

- **Metadata stays in Neon:** ownership, revisions, asset state, quotas. R2 holds only bytes.
- **Direct upload.** The API issues a presigned PUT; the browser uploads straight to R2. PDFs never pass through Vercel Functions and are never base64 JSON. Do not rely on any experimental Vercel payload-limit increase.
- **Upload flow:** specified in `sync-spec.md` section 7 (state machine `pending -> verifying -> confirmed | rejected`; presigned PUT to `pending/u/<userId>/<assetId>`, TTL 10 minutes; `complete` reads the object once into memory, verifies size, magic bytes and hash, writes the verified bytes to `final/u/<userId>/<docId>/<assetId>`, deletes the pending object; fallback is a server-only `quarantine/` copy). Because size is not provably enforced by the signature, **no production presigned upload ships until the gates in that section pass or you approve the inline/Worker alternative.** Class A cost per asset is about 2 (client PUT and server PUT; 3 with the quarantine fallback), Class B about 2 to 5; the free tier of 1 million Class A covers on the order of 330,000 to 500,000 assets a month (arithmetic, not measured).
- **Downloads:** presigned GET with a short TTL, issued only after an ownership check, over the S3 API domain. Browser caching of private URLs is not relied on.
- **Multipart:** needed only above the single-PUT comfort size. Set an application upload cap well below it for the pilot (25 MB per file, matching `sync-spec.md`); multipart is deferred until a measured need.
- **Small payloads:** page ink stays in Neon. Base64 JSON is a candidate only for small, strictly bounded payloads, subject to a measured limit (the repo records 4.5 MB for Vercel; page caps must sit far below that).
- **CORS:** allow only the production app origin (and the preview origin for testing), methods PUT and GET, specific headers, short max age. Propagation takes up to 30 seconds. Because an expired URL returns no CORS headers, the client must treat opaque upload failures as "retry with a fresh URL".
- **Orphan cleanup:** (a) request-time expiry of pending rows after 1 hour, never dependent on a scheduler; (b) a reaper comparing a bounded R2 list (Class A, so run rarely) against `doc_assets`; (c) lifecycle rules expiring `pending/` (and `quarantine/` if used) after 1 day and aborting incomplete multipart uploads after 1 day; (d) on document or account deletion, delete objects by prefix. Object deletion is free.
- **Application quotas (pilot defaults, proposals):** 25 MB per file, 100 MB total per user, 100 assets per document, 3 pending uploads per user, a per-user daily budget (200 MB) and a global daily upload budget (2 GB), both pilot placeholders, upload-url requests rate-limited per user in the existing database limiter, and a global kill switch (environment flag) that disables new uploads (all values must match `sync-spec.md` section 6). Every quota is checked against Neon, never against the client.
- **Usage monitoring:** a scheduled job or an operator procedure reads the R2 analytics API (31-day window) and compares against 10 GB, 1 million Class A and 10 million Class B; alert thresholds at 50 and 80 per cent through an existing operator channel. This depends on an API token whose creation needs your authorization.

## 4a. Application quotas are not a guarantee of zero spending

Quotas and budgets reduce risk; **they do not guarantee zero infrastructure spend**, because Cloudflare offers no spending cap that I could find and some billable activity never passes through our quota counters:

- **Abandoned uploads:** a client can PUT to a presigned URL and never call `complete`. The PUT is a billed Class A operation and the bytes occupy storage (billed on the average of daily peaks) until the sweep or the 1-day lifecycle rule removes them. Declared-size reservations do not bound real bytes while Content-Length is unenforced.
- **Orphaned objects:** crashes between steps, a failed delete, or a deleted document whose prefix delete failed leave objects with no row; they cost storage until a reaper (bounded listings are Class A) removes them.
- **Concurrent reservations:** the reservation check happens at POST under the lane lock, but the uploads themselves are outside it; many accounts, or many parallel POSTs, can create many live presigned URLs whose uploads land later. Per-user and global budgets are soft, approximate counters.
- **Unauthorized and unauthenticated requests:** leaked presigned URLs, or direct requests to the S3 endpoint, are served or rejected by Cloudflare without touching our counters. Whether a rejected (403) request is billed is **not stated on the pages I read**; successful GETs and HEADs are Class B.
- **Our own operations:** verification (HEAD, GET), copies, the reaper's listings and the usage-monitoring queries are billable operations we generate.
- **Account sign-up abuse:** open registration multiplies per-user quotas.
- **Price changes and failed payment:** 2027 pricing; a failed payment can lead to errors and eventual deletion.

So the honest statement is: "the pilot is designed to stay inside the free tier and the application bounds its own use, but spend is monitored, not capped." The 50 and 80 per cent usage alerts and the global kill switch are required operator controls; they need an API token and your authorization to set up.

## 5. Alternatives (not recommended now)

- **Keep PDFs local only for the first release.** Zero infrastructure, zero cost, no cross-device PDFs. Honest fallback if R2 conditions fail. [U]
- **Neon bytea for PDFs.** Rejected: no verified size limits, pool starvation risk (ASA condition 4).
- **Vercel Blob / S3.** Not researched in this session.

## 6. Decisions needed (updated 2026-12-09)

**Owner decision: R2 stays the preferred production candidate. Billing account activation and any provisioning are NOT authorized. Phase 2 uses local-only persistence, synthetic assets and locally stored PDFs; production storage and production Neon are not touched.** Remote sync, direct-upload enforcement and production assets are Phase 5 gates.

Original list:

1. Approve a Cloudflare account and billing relationship for the pilot, or choose the local-only PDF fallback.
2. Confirm payment-method and spend-control behaviour in the Cloudflare dashboard (items 1 and 2 above) before activation.
3. Approve the application quota defaults.
