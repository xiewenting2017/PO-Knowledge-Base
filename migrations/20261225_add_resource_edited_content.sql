-- ============================================================
-- 阶段资源在线编辑：持久化编辑后的表格/文本结构 + 版本快照
-- 说明：
--   - 仅新增可空列，不改动存量数据、不改其它表结构
--   - 原始文件仍保留在 Storage，不做覆盖；edited_content 为编辑结果 JSON
--   - 幂等：可重复执行
-- ============================================================

ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS edited_content TEXT;
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS edit_history TEXT;
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS original_search_text TEXT;

-- 校验
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'kb_stage_resources'
  AND column_name IN ('edited_content', 'edited_at', 'edit_history', 'original_search_text')
ORDER BY column_name;
