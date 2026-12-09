-- ============================================================
-- 管理中心建表脚本（一次性执行）
-- 使用方式：Supabase 控制台 → SQL Editor → 粘贴全部 → Run
-- ============================================================

-- 1. 工作空间表（多端知识库）
create table if not exists kb_workspaces (
  id          uuid primary key default gen_random_uuid(),
  platform    text not null unique,
  name        text not null,
  description text,
  icon        text default '知',
  color       text default '#2563eb',
  sort_order  integer default 999,
  is_active   boolean default true,
  created_at  timestamptz default now()
);

-- 2. 表单分类表
create table if not exists kb_categories (
  id          uuid primary key default gen_random_uuid(),
  platform    text default 'B端',
  name        text not null,
  description text,
  icon        text default '📁',
  color       text default '#eff6ff',
  sort_order  integer default 999,
  is_active   boolean default true,
  created_at  timestamptz default now(),
  unique (platform, name)
);

-- 3. 初始化默认工作空间
insert into kb_workspaces (platform, name, description, icon, color, sort_order)
values
  ('B端',     'B端产品知识库',     '面向 B端产品全流程的个人知识资产库', '知', '#2563eb', 1),
  ('C端',     'C端产品知识库',     '面向 C端产品的增长与体验知识库',     '知', '#7c3aed', 2),
  ('小程序端', '小程序端知识库',   '微信 / 支付宝小程序产品与运营知识库', '知', '#059669', 3)
on conflict (platform) do nothing;

-- 4. 初始化默认分类
insert into kb_categories (platform, name, description, icon, color, sort_order)
values
  ('B端', '市场与战略类',   '市场洞察、竞品分析、战略规划',   '📊', '#eff6ff', 1),
  ('B端', '需求与调研类',   '用户调研、需求文档、原型设计',   '📝', '#f0fdf4', 2),
  ('B端', '规划与设计类',   '产品规划、架构设计、UI/UX 设计', '🎨', '#fefce8', 3),
  ('B端', '研发与交付类',   '技术方案、开发文档、测试交付',   '🛠️', '#fdf2f8', 4),
  ('B端', '运营与商业化类', '运营增长、商业化、客户成功',     '📈', '#f5f3ff', 5)
on conflict (platform, name) do nothing;

-- 5. RLS 策略（放开读写，后续接 Auth 再收紧）
alter table kb_workspaces enable row level security;
alter table kb_categories enable row level security;

create policy "ws_all" on kb_workspaces for all using (true) with check (true);
create policy "cat_all" on kb_categories for all using (true) with check (true);
