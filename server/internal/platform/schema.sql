CREATE TABLE IF NOT EXISTS v2_users (
  id text PRIMARY KEY, email text NOT NULL UNIQUE,
  salt bytea NOT NULL, password_hash bytea NOT NULL,
  admin boolean NOT NULL DEFAULT false, disabled boolean NOT NULL DEFAULT false,
  header jsonb NOT NULL, revision bigint NOT NULL DEFAULT 1
);
ALTER TABLE v2_users ADD COLUMN IF NOT EXISTS purged_revision bigint NOT NULL DEFAULT 0;
-- 空恢复认证哈希表示还需以原登录密码验证并升级。
ALTER TABLE v2_users ADD COLUMN IF NOT EXISTS recovery_hash bytea;
ALTER TABLE v2_users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
CREATE TABLE IF NOT EXISTS v2_sessions (
  id text PRIMARY KEY, digest bytea UNIQUE NOT NULL,
  owner_id text NOT NULL REFERENCES v2_users ON DELETE CASCADE,
  device text NOT NULL, expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS v2_owner_sessions ON v2_sessions(owner_id);
CREATE TABLE IF NOT EXISTS v2_items (
  owner_id text NOT NULL REFERENCES v2_users ON DELETE CASCADE,
  id text NOT NULL, revision bigint NOT NULL, payload jsonb NOT NULL,
  PRIMARY KEY(owner_id, id)
);
CREATE INDEX IF NOT EXISTS v2_changes ON v2_items(owner_id,revision);
CREATE TABLE IF NOT EXISTS v2_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  mode text NOT NULL DEFAULT 'invite' CHECK (mode IN ('invite','open','closed'))
);
ALTER TABLE v2_policy ADD COLUMN IF NOT EXISTS auth_scope uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE v2_policy ADD COLUMN IF NOT EXISTS restrict_domains boolean NOT NULL DEFAULT false;
ALTER TABLE v2_policy ADD COLUMN IF NOT EXISTS domains text[] NOT NULL DEFAULT '{}';
INSERT INTO v2_policy DEFAULT VALUES ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS v2_invites (
  digest bytea PRIMARY KEY, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS brand_icons (
  id text PRIMARY KEY,
  name text NOT NULL,
  aliases text[] NOT NULL DEFAULT '{}',
  domains text[] NOT NULL DEFAULT '{}',
  source_kind text NOT NULL CHECK(source_kind IN ('upload', 'image', 'website', 'library')),
  source_url text NOT NULL DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  built_in boolean NOT NULL DEFAULT false,
  revision bigint NOT NULL DEFAULT 1,
  version text NOT NULL DEFAULT '',
  last_success timestamptz,
  last_error text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS brand_sources (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  hosts text[] NOT NULL DEFAULT '{}'
);
INSERT INTO brand_sources DEFAULT VALUES ON CONFLICT DO NOTHING;
