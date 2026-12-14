import { createHash } from 'node:crypto'
import type { Db, Queryable } from '../db.ts'
import type { PushTarget } from './transport.ts'

export const MAX_DEVICES_PER_ACCOUNT = 10
/** Removed devices leave a small marker for this long, so a late request cannot bring them back. */
export const TOMBSTONE_DAYS = 7
/** A device whose browser has not confirmed it is still signed in for this long is left alone. */
export const STALE_DEVICE_DAYS = 30

const REVOKE = 'endpoint = NULL, p256dh = NULL, auth = NULL'

export const endpointHash = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex')

export interface Registration {
  endpoint: string
  p256dh: string
  auth: string
  installationId: string
  label?: string | undefined
  platform: 'ios' | 'android' | 'desktop' | 'other'
  expiresAt?: Date | null | undefined
  seq: number
  /**
   * `enroll` is the person turning notifications on for this browser: it may create, move or bring back a device.
   * `refresh` is the app saying it is still here: it only updates a live device of this account. A device that was
   * removed, moved to someone else or forgotten is never brought back by a refresh.
   * `rotate` is the browser's own address having changed: allowed only when the address it replaces is still a live device of this
   * account from the same installation, and then it takes that device's place. If that device was removed, nothing is brought back.
   */
  intent: 'enroll' | 'refresh' | 'rotate'
  /** For `rotate`: the address this browser had before. It must still be a live device of this account from the same installation. */
  replaces?: string | undefined
}

export type RegisterResult =
  | { status: 'registered'; id: string; created: boolean; reboundFrom: string | null }
  | { status: 'stale' }
  | { status: 'too-many' }
  | { status: 'removed' }

/**
 * Binds this browser's subscription to the signed-in account. Repeating it changes nothing.
 * If the endpoint belonged to another account it moves here: the browser that holds it is the one asking,
 * and the old account must never be sent anything through it again. A request older than the last one the
 * browser sent for this endpoint is ignored.
 */
export async function registerSubscription(db: Db, userId: string, r: Registration): Promise<RegisterResult> {
  // One transaction, with this account's registrations taking turns, so the checks and the write cannot be separated by another request.
  return db.tx(async (t) => {
    await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`push:${userId}`])
    return register(t, userId, r)
  })
}

async function register(db: Queryable, userId: string, r: Registration): Promise<RegisterResult> {
  const hash = endpointHash(r.endpoint)
  const { rows: existing } = await db.query<{ id: string; user_id: string; client_seq: string; revoked_at: Date | null }>(
    'SELECT id, user_id, client_seq, revoked_at FROM push_subscriptions WHERE endpoint_hash = $1 FOR UPDATE',
    [hash],
  )
  const row = existing[0]
  if (r.intent === 'rotate') {
    const { rows: old } = r.replaces
      ? await db.query<{ id: string; user_id: string; installation_id: string; revoked_at: Date | null }>('SELECT id, user_id, installation_id, revoked_at FROM push_subscriptions WHERE endpoint_hash = $1 FOR UPDATE', [endpointHash(r.replaces)])
      : { rows: [] }
    const was = old[0]
    if (!was || was.revoked_at !== null || was.user_id !== userId || was.installation_id !== r.installationId) return { status: 'removed' }
    // The old address stops here, and the new one takes its place below.
    await db.query(`UPDATE push_subscriptions SET ${REVOKE}, revoked_at = now() WHERE id = $1`, [was.id])
  }
  if (r.intent === 'refresh' && (!row || row.revoked_at !== null || row.user_id !== userId)) return { status: 'removed' }
  if (row && r.seq <= Number(row.client_seq)) return { status: 'stale' }

  const { rows: count } = await db.query<{ n: string }>(
    'SELECT count(*) AS n FROM push_subscriptions WHERE user_id = $1 AND revoked_at IS NULL AND endpoint_hash <> $2',
    [userId, hash],
  )
  if (Number(count[0]!.n) >= MAX_DEVICES_PER_ACCOUNT) return { status: 'too-many' }

  const rebound = row && row.revoked_at === null && row.user_id !== userId
  if (rebound) {
    // Whatever was waiting to go to the old account through this device is dropped.
    await db.query("DELETE FROM notification_deliveries WHERE subscription_id = $1 AND state IN ('retry')", [row.id])
  }
  const { rows } = await db.query<{ id: string; created: boolean }>(
    `INSERT INTO push_subscriptions AS s
       (user_id, installation_id, endpoint, endpoint_hash, p256dh, auth, label, platform, expires_at, client_seq)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (endpoint_hash) DO UPDATE SET
       -- A device handed to someone else starts clean: no label and no history of the earlier account.
       label              = CASE WHEN s.user_id = excluded.user_id THEN COALESCE(excluded.label, s.label) ELSE excluded.label END,
       last_success_at    = CASE WHEN s.user_id = excluded.user_id THEN s.last_success_at ELSE NULL END,
       user_id            = excluded.user_id,
       installation_id    = excluded.installation_id,
       endpoint           = excluded.endpoint,
       p256dh             = excluded.p256dh,
       auth               = excluded.auth,
       platform           = excluded.platform,
       expires_at         = excluded.expires_at,
       client_seq         = excluded.client_seq,
       failure_count      = 0,
       revoked_at         = NULL,
       last_reconciled_at = now()
     WHERE s.client_seq < excluded.client_seq
     RETURNING id, (xmax = 0) AS created`,
    [userId, r.installationId, r.endpoint, hash, r.p256dh, r.auth, r.label ?? null, r.platform, r.expiresAt ?? null, r.seq],
  )
  // The write is refused when a newer request got in first.
  if (rows.length === 0) return { status: 'stale' }
  return { status: 'registered', id: rows[0]!.id, created: rows[0]!.created, reboundFrom: rebound ? row.user_id : null }
}


/**
 * Removes this account's subscription for an endpoint. Repeating it, or removing one that was never
 * registered, is fine. Another account's subscription is never touched.
 * Leaves a marker (no keys) so a registration that was delayed in transit cannot undo it.
 */
export async function revokeByEndpoint(db: Queryable, userId: string, endpoint: string, seq: number): Promise<void> {
  // Timers this browser started stop too: nobody is left using it to hear them.
  await db.query(
    `UPDATE notification_jobs SET state = 'cancelled', updated_at = now()
     WHERE user_id = $1 AND source_kind = 'pomodoro' AND state IN ('pending', 'retry')
       AND installation_id = (SELECT installation_id FROM push_subscriptions WHERE endpoint_hash = $2 AND user_id = $1)`,
    [userId, endpointHash(endpoint)],
  )
  await db.query(
    `INSERT INTO push_subscriptions AS s (user_id, installation_id, endpoint_hash, client_seq, revoked_at)
     VALUES ($1, 'removed--', $2, $3, now())
     ON CONFLICT (endpoint_hash) DO UPDATE SET
       ${REVOKE}, revoked_at = COALESCE(s.revoked_at, now()), client_seq = GREATEST(s.client_seq, excluded.client_seq)
     WHERE s.user_id = excluded.user_id AND s.client_seq <= excluded.client_seq`,
    [userId, endpointHash(endpoint), seq],
  )
}

/** Removes every device of an account: signing out everywhere, or a password change after a worry. */
export async function revokeAllForUser(db: Queryable, userId: string): Promise<void> {
  await db.query(`UPDATE push_subscriptions SET ${REVOKE}, revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [userId])
}

/** Removes one of the account's devices from the device list. Only the account's own. */
export async function revokeById(db: Queryable, userId: string, id: string): Promise<boolean> {
  const { rows } = await db.query(`UPDATE push_subscriptions SET ${REVOKE}, revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id`, [id, userId])
  return rows.length > 0
}

export async function renameDevice(db: Queryable, userId: string, id: string, label: string | null): Promise<boolean> {
  const { rows } = await db.query('UPDATE push_subscriptions SET label = $3 WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id', [id, userId, label])
  return rows.length > 0
}

export interface Device {
  id: string
  label: string | null
  platform: string
  createdAt: string
  lastSuccessAt: string | null
}

export async function listDevices(db: Queryable, userId: string): Promise<Device[]> {
  const { rows } = await db.query<{ id: string; label: string | null; platform: string; created_at: Date; last_success_at: Date | null }>(
    'SELECT id, label, platform, created_at, last_success_at FROM push_subscriptions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at',
    [userId],
  )
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    platform: r.platform,
    createdAt: r.created_at.toISOString(),
    lastSuccessAt: r.last_success_at?.toISOString() ?? null,
  }))
}

export interface ActiveSubscription extends PushTarget {
  id: string
  user_id: string
  /** The registration this send was started for. A device that is registered again (or moves to another account) has a new one. */
  client_seq: string
}

/**
 * The devices a notification for this account may go to, found in one query that ties the device to the account
 * and checks the account is still active. A device that moved to another account is not in this list.
 */
export async function activeSubscriptions(db: Queryable, userId: string): Promise<ActiveSubscription[]> {
  const { rows } = await db.query<ActiveSubscription>(
    `SELECT s.id, s.user_id, s.client_seq::text AS client_seq, s.endpoint, s.p256dh, s.auth
     FROM push_subscriptions s JOIN users u ON u.id = s.user_id
     WHERE s.user_id = $1 AND u.is_active AND s.revoked_at IS NULL
       AND (s.expires_at IS NULL OR s.expires_at > now())
       AND s.last_reconciled_at > now() - make_interval(days => $2)
     ORDER BY s.created_at, s.id`,
    [userId, STALE_DEVICE_DAYS],
  )
  return rows
}

/** Marks a device as no longer reachable (the push service said it is gone). Its address and keys are dropped. */
export async function markGone(db: Queryable, sub: Pick<ActiveSubscription, 'id' | 'client_seq'>): Promise<void> {
  // Only the registration the send was for: a device that moved or was registered again meanwhile is left alone.
  await db.query(`UPDATE push_subscriptions SET ${REVOKE}, revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 AND client_seq = $2`, [sub.id, sub.client_seq])
}

export async function markDelivered(db: Queryable, sub: Pick<ActiveSubscription, 'id' | 'client_seq'>): Promise<void> {
  await db.query('UPDATE push_subscriptions SET last_success_at = now(), failure_count = 0 WHERE id = $1 AND client_seq = $2', [sub.id, sub.client_seq])
}

/** Is this still the same live device of this account, right now? Asked just before each send. */
export async function stillSubscribed(db: Queryable, userId: string, sub: Pick<ActiveSubscription, 'id' | 'client_seq'>): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM push_subscriptions WHERE id = $1 AND user_id = $2 AND client_seq = $3 AND revoked_at IS NULL', [sub.id, userId, sub.client_seq])
  return rows.length > 0
}

/** Removes markers and revoked rows once nobody can still be racing them. */
export async function purgeSubscriptions(db: Queryable): Promise<void> {
  await db.query('DELETE FROM push_subscriptions WHERE revoked_at IS NOT NULL AND revoked_at < now() - make_interval(days => $1)', [TOMBSTONE_DAYS])
}
