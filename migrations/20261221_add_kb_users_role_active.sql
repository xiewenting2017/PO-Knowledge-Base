-- ============================================================
-- kb_users 增加 role / is_active
-- 目标：关闭公开注册，改为「管理员预置账号 + 白名单登录」
-- 说明：
--   - 仅新增两列，不改动其它表、不改 id 类型、不改密码哈希格式
--   - 幂等：可重复执行
--   - 执行后会读取一次用户列表用于校验（不含 password_hash）
-- ============================================================

ALTER TABLE kb_users ADD COLUMN IF NOT EXISTS role      TEXT    NOT NULL DEFAULT 'user';
ALTER TABLE kb_users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- 首个管理员：沿用现有测试账号（按需改成你自己的管理员邮箱）
UPDATE kb_users SET role = 'admin', updated_at = now() WHERE lower(email) = 'test@test.com';

-- 校验
SELECT email, name, role, is_active, created_at FROM kb_users ORDER BY created_at;
