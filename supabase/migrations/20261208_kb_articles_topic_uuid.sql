-- ============================================================
-- kb_articles.topic_id：从 text 改为 uuid 外键
-- 兼容老数据：先把旧的 `${stageNo}-${topicNo}` 字符串回填成 kb_topics.uuid
-- ============================================================

-- 1) 给 kb_topics 加一个 no 字段（如果还没有），方便按编号匹配
alter table kb_topics
  add column if not exists no text;

-- 2) 把已存在的 kb_topics 按 sort_order 自动编号（如 01 / 02 / ...）
-- 仅在 no 为空时填充一次
update kb_topics
set no = lpad(row_number() over (partition by stage_id order by sort_order, created_at)::text, 2, '0')
where no is null;

-- 3) 给 kb_articles.topic_id 加一个临时 uuid 列
alter table kb_articles
  add column if not exists topic_id_uuid uuid;

-- 4) 把旧的 text topic_id（如 "02-01"）回填成真实 uuid
-- 匹配逻辑：kb_topics.stage_id = 旧 key 的前两段（stageNo），kb_topics.no = 旧 key 的后两段（topicNo）
update kb_articles a
set topic_id_uuid = t.id
from kb_topics t
where a.topic_id is not null
  and a.topic_id_uuid is null
  and split_part(a.topic_id, '-', 1) = t.stage_id      -- stageNo 匹配
  and split_part(a.topic_id, '-', 2) = t.no;           -- topicNo 匹配

-- 5) 检查回填结果：应该返回 0 行（全部回填成功）
-- select * from kb_articles where topic_id is not null and topic_id_uuid is null;

-- 6) 切换默认列：把 topic_id_uuid 改名成 topic_id
-- 先备份旧列（保留 7 天，确认无问题再删）
alter table kb_articles rename column topic_id      to topic_id_old;
alter table kb_articles rename column topic_id_uuid to topic_id;

-- 7) 给新 topic_id 加索引
create index if not exists idx_kb_articles_topic on kb_articles(topic_id);

-- 8)（可选）加外键约束：确保 topic_id 一定指向 kb_topics.id
-- alter table kb_articles
--   add constraint fk_kb_articles_topic
--   foreign key (topic_id) references kb_topics(id) on delete cascade;

-- 9) 跑确认查询：
-- select id, topic_id, title, created_at from kb_articles order by created_at desc limit 10;
