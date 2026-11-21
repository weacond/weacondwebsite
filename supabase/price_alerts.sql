-- supabase/price_alerts.sql — 价格告警 + Web Push 订阅表（配合 pages/api/cron/alerts.js）
--
-- 设计：与 supabase/schema.sql / marketplace.sql 同风格（Postgres）。两张表：
--   push_subscriptions：用户浏览器订阅（端点 + 加密密钥），cron 取它做推送目标。
--   price_alerts：用户的价格告警（标的 + 方向 + 阈值 + 启用开关）。
-- 两者经 user_id 关联（一个用户多条订阅 / 多条告警）。
--
-- 隐私：endpoint / keys 属推送基础设施，非用户 PII（不含 email）；但 keys 是会话密钥，
-- 仅服务端 service_role 可读写，绝不回传前端。
-- RLS：cron 用 service_role（绕过 RLS）读取；本迁移保留 RLS 启用 + 策略，按 user_id 隔离查询，
-- 避免任意用户窥探/篡改他人订阅（对齐项目「不信任客户端、按 user 隔离」原则）。

-- ── 1. 推送订阅 ──────────────────────────────────────────────────────────────────────
create table if not exists push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid,                       -- 归属（可空：未登录订阅先存，登录后可关联）
  endpoint     text not null,              -- 推送端点 URL（浏览器/厂商生成）
  keys         jsonb not null,            -- 订阅加密密钥原样存（p256dh/auth 等，避免假设固定键名）
  ua_platform  text,                      -- 浏览器 UA 平台（可选，便于统计/过滤）
  ua_family    text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  last_seen    timestamptz,              -- 最近一次 cron 实际推送成功的时刻（便于清理僵尸订阅）
  -- 端点全局唯一：同一浏览器端点不重复存；upsert onConflict=endpoint 幂等
  unique (endpoint)
);
create index if not exists push_subscriptions_user_id_idx on push_subscriptions (user_id);

-- ── 2. 价格告警 ──────────────────────────────────────────────────────────────────────
create table if not exists price_alerts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid,
  ticker      text not null,             -- 标的代码（大写，如 BTCUSD / AAPL）
  direction   text not null default 'above'
              check (direction in ('above','below','crossed')),  -- 突破方向
  threshold   double precision not null, -- 触发价位
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  last_fired  timestamptz,              -- 最近一次触发时刻（去重/节流用，避免重复轰炸）
  -- 同一用户同一标的不重复设同类告警；upsert onConflict=(user_id,ticker) 幂等
  unique (user_id, ticker)
);
create index if not exists price_alerts_user_id_idx on price_alerts (user_id);
create index if not exists price_alerts_active_idx on price_alerts (active);

-- ── 3. RLS（按 user_id 隔离；cron 用 service_role 绕过）───────────────────────────────
alter table push_subscriptions enable row level security;
alter table price_alerts enable row level security;

-- 允许登录用户读写「自己的」记录（若 user_id 与 auth.uid() 匹配）；未登录(user_id null)不开放
create policy "push_subs_self" on push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "price_alerts_self" on price_alerts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── 4. 可选：updated_at 自动维护 ─────────────────────────────────────────────────────
-- create or replace function set_updated_at() returns trigger as $$
-- begin new.updated_at = now(); return new; end; $$ language plpgsql;
-- create trigger push_subs_touch before update on push_subscriptions
--   for each row execute function set_updated_at();
-- create trigger price_alerts_touch before update on price_alerts
--   for each row execute function set_updated_at();
