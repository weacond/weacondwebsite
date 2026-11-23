-- supabase/price_alerts.sql — 价格告警 + Web Push 订阅表（配合 pages/api/cron/alerts.js）
--
-- 设计：与 supabase/schema.sql / marketplace.sql 同风格（Postgres）。两张表：
--   push_subscriptions：用户浏览器订阅（端点 + 加密密钥），cron 取它做推送目标。
--   price_alerts：用户的价格告警（标的 + 方向 + 阈值 + 启用开关）。
-- 两者经 user_id 关联（一个用户多条订阅 / 多条告警）。
--
-- 隐私：endpoint / keys 属推送基础设施，非用户 PII（不含 email）；但 keys 是会话密钥，
-- 仅服务端 service_role 可读写，绝不回传前端。
-- RLS：开启 RLS（anon 默认无任何访问）；写/读统一走 service_role key（绕过 RLS），
-- 对齐 supabase/marketplace.sql 约定（不建 anon 读策略、写走 service_role）。
-- 字段契约对齐代码单一事实源（lib/alerts.js / pages/api/alerts.js / lib/alertDispatch.js）：
--   price_alerts.price（非 threshold）、user_id text（非 uuid）、唯一键 (user_id, ticker, direction)。
-- ⚠️ 这三项曾与代码不符（threshold/uuid/两列），导致 cron 读出的行无 price 列、唯一键不匹配，
--    告警在生产静默永不触发。改 schema 时务必保持与代码一致（tests/priceAlertsSchema.test.mjs 守卫）。

-- ── 1. 推送订阅 ──────────────────────────────────────────────────────────────────────
create table if not exists push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      text,                       -- 归属（可空）；代码契约用字符串 email/userId（见 tests/alertsApi.test 断言 user_id==="u@x.com"），故 text 非 uuid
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
  user_id     text,                       -- 归属（可空）；代码契约用字符串 email/userId，故 text 非 uuid
  ticker      text not null,             -- 标的代码（大写，如 BTCUSD / AAPL）
  direction   text not null default 'above'
              check (direction in ('above','below')),  -- 突破方向（代码仅处理 above/below；crossed 预留未启用）
  price       double precision not null, -- 触发价位（代码契约字段名 = price；evaluateAlert/buildAlertPushPayload 读 alert.price）
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  last_fired  timestamptz,              -- 最近一次触发时刻；cron 按 ALERTS_COOLDOWN_MS 节流（shouldFireNow 读它、markFired 回写它，防轰炸）
  -- 同一用户同一标的同方向只保留最新一条；upsert onConflict=(user_id,ticker,direction) 幂等（见 pages/api/alerts.js）
  unique (user_id, ticker, direction)
);
create index if not exists price_alerts_user_id_idx on price_alerts (user_id);
create index if not exists price_alerts_active_idx on price_alerts (active);

-- ── 3. RLS（按 user_id 隔离；cron 用 service_role 绕过）───────────────────────────────
alter table push_subscriptions enable row level security;
alter table price_alerts enable row level security;

-- RLS 对齐 supabase/marketplace.sql 约定：开启 RLS（anon 默认无任何访问），
-- 写/读统一走 service_role key（绕过 RLS；见 pages/api/alerts.js、pages/api/push.js、pages/api/cron/alerts.js）。
-- 原 user_id = auth.uid() 的自策略已移除：user_id 现为字符串 email，与 uuid 型 auth.uid() 永不相等（恒不匹配），
-- 保留只会误导运维以为「登录用户可直接读写库」，故按 marketplace.sql 不建 anon 策略。
drop policy if exists "push_subs_self" on push_subscriptions;
drop policy if exists "price_alerts_self" on price_alerts;

-- ── 4. 可选：updated_at 自动维护 ─────────────────────────────────────────────────────
-- create or replace function set_updated_at() returns trigger as $$
-- begin new.updated_at = now(); return new; end; $$ language plpgsql;
-- create trigger push_subs_touch before update on push_subscriptions
--   for each row execute function set_updated_at();
-- create trigger price_alerts_touch before update on price_alerts
--   for each row execute function set_updated_at();
