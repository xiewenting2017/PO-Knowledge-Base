-- ============================================================
-- AI 会话与文章/资源绑定：同一会话多次存入汇总到同一篇文章
-- 说明：
--   - 仅新增可空列与索引，不改动存量数据、不改其它表结构
--   - 幂等：可重复执行
-- ============================================================

ALTER TABLE kb_articles        ADD COLUMN IF NOT EXISTS ai_conversation_id TEXT;
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS ai_conversation_id TEXT;

CREATE INDEX IF NOT EXISTS idx_kb_articles_ai_conv ON kb_articles(ai_conversation_id);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_ai_conv ON kb_stage_resources(ai_conversation_id);
