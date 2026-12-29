-- ============================================================
-- 管理员模板管理：新建 kb_templates + kb_template_usages 两张表
-- 字段：
--   kb_templates：template_key / name / description / industry / industry_label / badge
--                 / icon / icon_type / color / p0_enabled / checklist_name / checklist_mode
--                 / workspace_preset / categories / stages / p0_modules
--                 / is_active / is_recommended / sort_order / updated_by / updated_at / created_at
--   kb_template_usages：记录模板被工作区使用过（创建 / 套用），用于删除保护
-- 说明：
--   - 两张表均不加入 /api/db 通用白名单，只能通过专用接口访问
--     * 登录用户：GET /api/templates、POST /api/templates/usage
--     * 管理员：/api/admin/templates*（requireAdmin）
--   - 初始数据（4 个内置模板）由服务启动时 ensureTemplateSeed() 从 src/lib/kbTemplates.js
--     幂等写入（ON CONFLICT (template_key) DO NOTHING），保持单一数据源
--   - 通用空白模板不入库，固定为前端第 6 张卡片
--   - 不改动 VLM / RAG、P0 自查、用户管理等既有表
-- ============================================================

CREATE TABLE IF NOT EXISTS kb_templates (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_key     TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  industry         TEXT NOT NULL DEFAULT 'general',
  industry_label   TEXT NOT NULL DEFAULT '通用',
  badge            TEXT NOT NULL DEFAULT '',
  icon             TEXT NOT NULL DEFAULT '知',
  icon_type        TEXT NOT NULL DEFAULT 'layers',
  color            TEXT NOT NULL DEFAULT '#2563eb',
  p0_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
  checklist_name   TEXT NOT NULL DEFAULT '检查项',
  checklist_mode   TEXT NOT NULL DEFAULT 'general',
  workspace_preset JSONB NOT NULL DEFAULT '{}'::jsonb,
  categories       JSONB NOT NULL DEFAULT '[]'::jsonb,
  stages           JSONB NOT NULL DEFAULT '[]'::jsonb,
  p0_modules       JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  is_recommended   BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order       INTEGER NOT NULL DEFAULT 999,
  updated_by       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kb_templates_order
  ON kb_templates(is_active, is_recommended DESC, sort_order ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS kb_template_usages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_key TEXT NOT NULL,
  workspace_id TEXT,
  user_id      TEXT,
  action       TEXT NOT NULL DEFAULT 'create',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kb_template_usages_key
  ON kb_template_usages(template_key);
CREATE INDEX IF NOT EXISTS idx_kb_template_usages_workspace
  ON kb_template_usages(workspace_id);

-- 校验
SELECT template_key, name, industry, is_active, is_recommended, sort_order, updated_at
FROM kb_templates ORDER BY is_recommended DESC, sort_order ASC;
