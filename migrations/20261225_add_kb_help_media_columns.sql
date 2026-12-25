-- ============================================================
-- 帮助中心媒体字段：kb_help_articles 增加 screenshot_url / video_url / video_caption / video_duration
-- 说明：
--   - 仅新增 4 列，不改动 RAG / 业务表
--   - 幂等：可重复执行
--   - 媒体仍按条目存在 content.items[].image / video，保存时同步镜像首个条目到这 4 列
--   - 值为规范存储路径（help/xxx.png）或外部 http(s) 链接
-- ============================================================

ALTER TABLE kb_help_articles ADD COLUMN IF NOT EXISTS screenshot_url  TEXT;
ALTER TABLE kb_help_articles ADD COLUMN IF NOT EXISTS video_url       TEXT;
ALTER TABLE kb_help_articles ADD COLUMN IF NOT EXISTS video_caption   TEXT;
ALTER TABLE kb_help_articles ADD COLUMN IF NOT EXISTS video_duration  TEXT;

-- 校验
SELECT module_key, title, screenshot_url, video_url, video_caption, video_duration
FROM kb_help_articles ORDER BY sort_order;
