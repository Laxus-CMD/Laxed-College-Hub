-- Push subscriptions and notification settings. Additive only: nothing existing is changed.

-- One row per browser that agreed to notifications. A subscription belongs to a browser, so one endpoint
-- is bound to one account at a time. Registering it again from another account moves it.
CREATE TABLE push_subscriptions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- A random id the browser keeps. A hint for the device list, never proof of anything.
  installation_id    text NOT NULL CHECK (char_length(installation_id) BETWEEN 8 AND 64),
  -- The address is a capability: whoever has it can send to the browser. It is dropped when the row is revoked.
  endpoint           text CHECK (endpoint ~ '^https://' AND char_length(endpoint) <= 2048),
  -- sha256 of the endpoint: what is compared and logged, so the address itself stays out of logs.
  endpoint_hash      text NOT NULL,
  p256dh             text CHECK (char_length(p256dh) <= 200),
  auth               text CHECK (char_length(auth) <= 100),
  label              text CHECK (char_length(label) <= 60),
  platform           text NOT NULL DEFAULT 'other' CHECK (platform IN ('ios', 'android', 'desktop', 'other')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  last_success_at    timestamptz,
  -- Every time the browser confirmed it is still signed in here. A device that has not for a month is left alone.
  last_reconciled_at timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz,
  failure_count      integer NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  -- The browser's own clock at its last register or remove. A delayed request carrying an older number than the
  -- one stored is ignored, so it cannot bring back a subscription that was removed.
  client_seq         bigint NOT NULL DEFAULT 0,
  revoked_at         timestamptz,
  -- A live row has its address and keys. A revoked row keeps none of them, only the hash and the marker.
  CONSTRAINT push_live_has_keys CHECK (revoked_at IS NOT NULL OR (endpoint IS NOT NULL AND p256dh IS NOT NULL AND auth IS NOT NULL)),
  CONSTRAINT push_revoked_has_no_keys CHECK (revoked_at IS NULL OR (endpoint IS NULL AND p256dh IS NULL AND auth IS NULL))
);
CREATE UNIQUE INDEX push_subscriptions_endpoint_key ON push_subscriptions (endpoint_hash);
-- The device list and the sender only ever look at an account's live subscriptions.
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX push_subscriptions_revoked_idx ON push_subscriptions (revoked_at) WHERE revoked_at IS NOT NULL;

-- One row per account, created when the student turns notifications on. The shape is checked by the server
-- (server/notify/settings.ts) before it is saved, and read back safely.
CREATE TABLE notification_settings (
  user_id    uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  settings   jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
