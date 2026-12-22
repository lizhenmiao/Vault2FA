-- 只在空 schema 初始化。缺表或认证范围丢失时停止，避免误建第二套保险库。
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_tables WHERE schemaname = current_schema()) THEN
    IF (SELECT count(*) FROM pg_tables WHERE schemaname = current_schema()
        AND tablename IN ('users','sessions','vault_items','registration_policy','invitations')) <> 5 THEN
      RAISE EXCEPTION '平台表结构不匹配' USING ERRCODE = 'P2001';
    END IF;
    IF NOT EXISTS (SELECT FROM registration_policy WHERE singleton AND auth_scope IS NOT NULL) THEN
      RAISE EXCEPTION '缺少部署认证范围' USING ERRCODE = 'P2001';
    END IF;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY, email text NOT NULL UNIQUE,
  salt bytea NOT NULL, password_hash bytea NOT NULL,
  admin boolean NOT NULL DEFAULT false, disabled boolean NOT NULL DEFAULT false,
  header jsonb NOT NULL, revision bigint NOT NULL DEFAULT 1,
  purged_revision bigint NOT NULL DEFAULT 0,
  recovery_hash bytea NOT NULL,
  last_login_at timestamptz
);
CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY, digest bytea UNIQUE NOT NULL,
  owner_id text NOT NULL REFERENCES users ON DELETE CASCADE,
  device text NOT NULL, expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_owner_idx ON sessions(owner_id);
CREATE TABLE IF NOT EXISTS vault_items (
  owner_id text NOT NULL REFERENCES users ON DELETE CASCADE,
  id text NOT NULL, revision bigint NOT NULL, payload jsonb NOT NULL,
  PRIMARY KEY(owner_id, id)
);
CREATE INDEX IF NOT EXISTS vault_items_owner_revision_idx ON vault_items(owner_id,revision);
CREATE TABLE IF NOT EXISTS registration_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  mode text NOT NULL DEFAULT 'invite' CHECK (mode IN ('invite','open','closed')),
  auth_scope uuid NOT NULL DEFAULT gen_random_uuid(),
  restrict_domains boolean NOT NULL DEFAULT false,
  domains text[] NOT NULL DEFAULT '{}'
);
INSERT INTO registration_policy DEFAULT VALUES ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS invitations (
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
