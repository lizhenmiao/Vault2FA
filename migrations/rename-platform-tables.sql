-- 仅用于已完成单主密码切换的 PostgreSQL 部署。停写并验证备份后，在目标数据库执行一次。
-- 使用与应用相同的 schema。脚本只改元数据，保留账号、会话、密文、部署认证范围及同步版本。
BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE v2_users, v2_sessions, v2_items, v2_policy, v2_invites IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT FROM v2_users WHERE recovery_hash IS NULL) THEN
    RAISE EXCEPTION '仍有账号未完成单主密码切换，已取消改名';
  END IF;
  IF NOT EXISTS (SELECT FROM v2_policy WHERE singleton AND auth_scope IS NOT NULL) THEN
    RAISE EXCEPTION '未找到部署认证范围，已取消改名';
  END IF;
END $$;

-- 目标名冲突、源结构不完整或重复执行时由 PostgreSQL 中止事务，禁止覆盖现有对象。
ALTER TABLE v2_users RENAME TO users;
ALTER TABLE v2_sessions RENAME TO sessions;
ALTER TABLE v2_items RENAME TO vault_items;
ALTER TABLE v2_policy RENAME TO registration_policy;
ALTER TABLE v2_invites RENAME TO invitations;
ALTER TABLE users ALTER COLUMN recovery_hash SET NOT NULL;

-- 主键、唯一约束的关联索引会随约束一起改名。
ALTER TABLE users RENAME CONSTRAINT v2_users_pkey TO users_pkey;
ALTER TABLE users RENAME CONSTRAINT v2_users_email_key TO users_email_key;
ALTER TABLE sessions RENAME CONSTRAINT v2_sessions_pkey TO sessions_pkey;
ALTER TABLE sessions RENAME CONSTRAINT v2_sessions_digest_key TO sessions_digest_key;
ALTER TABLE sessions RENAME CONSTRAINT v2_sessions_owner_id_fkey TO sessions_owner_id_fkey;
ALTER TABLE vault_items RENAME CONSTRAINT v2_items_pkey TO vault_items_pkey;
ALTER TABLE vault_items RENAME CONSTRAINT v2_items_owner_id_fkey TO vault_items_owner_id_fkey;
ALTER TABLE registration_policy RENAME CONSTRAINT v2_policy_pkey TO registration_policy_pkey;
ALTER TABLE registration_policy RENAME CONSTRAINT v2_policy_singleton_check TO registration_policy_singleton_check;
ALTER TABLE registration_policy RENAME CONSTRAINT v2_policy_mode_check TO registration_policy_mode_check;
ALTER TABLE invitations RENAME CONSTRAINT v2_invites_pkey TO invitations_pkey;
ALTER INDEX v2_owner_sessions RENAME TO sessions_owner_idx;
ALTER INDEX v2_changes RENAME TO vault_items_owner_revision_idx;
COMMIT;
