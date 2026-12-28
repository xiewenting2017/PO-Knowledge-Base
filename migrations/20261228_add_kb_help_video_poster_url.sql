-- ============================================================
-- 帮助中心视频封面字段：kb_help_articles 增加 poster_url
-- 说明：
--   - 仅新增 1 列，不改动 RAG / 业务表
--   - 幂等：可重复执行
--   - 封面仍按条目存在 content.items[].video.poster，保存时同步镜像首个条目到 poster_url
--   - 值为规范存储路径（help/xxx.jpg）或外部 http(s) 链接
-- ============================================================

ALTER TABLE kb_help_articles ADD COLUMN IF NOT EXISTS poster_url TEXT;

-- 校验
SELECT module_key, title, poster_url
FROM kb_help_articles ORDER BY sort_order;
