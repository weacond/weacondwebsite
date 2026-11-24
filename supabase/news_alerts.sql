-- supabase/news_alerts.sql — 突发新闻告警表（配合 pages/api/cron/news-alerts.js）
--
-- 设计：镜像 supabase/price_alerts.sql 风格（Postgres）。一张表：
--   news_alerts：用户的突发新闻告警（可选 ticker + 关键词数组 + 可选 severity + 启用开关）。
--   经 user_id 与 push_subscriptions（见 price_alerts.sql）关联；cron 取本表 + 订阅做分发。
--
-- 隐私：本表不含 endpoint / keys（推送基础设施在 push_subscriptions）；仅存告警规则，无 PII。
-- RLS：开启 RLS（anon 默认无任何访问）；写/读统一走 service_role key（绕过 RLS），
--      对齐 supabase/marketplace.sql 约定（不建 anon 读策略、写走 service_role）。
-- 字段契约对齐代码单一事实源（lib/newsAlerts.js / lib/newsDispatch.js / pages/api/news-alerts.js）：
--   news_alerts.user_id text（非 uuid，email 非 uuid）；keywords jsonb；唯一键 (user_id, signature)。
-- ⚠️ 改 schema 时务必保持与代码一致（tests/newsAlertsSchema.test.mjs 守卫）。

-- ── 1. 突发新闻告警 ──────────────────────────────────────────────────────────────
create table if not exists news_alerts (
  id          uuid primary key default gen_random_uuid(),
  user_id     text,                       -- 归属（可空）；代码契约用字符串 email/userId，故 text 非 uuid
  ticker      text,                       -- 可选标的（仅关键词时无 ticker，故可空，区别于 price_alerts 的 not null）
  keywords    jsonb not null default '[]', -- 关键词数组（去空去重；代码侧 normalizeKeywords）
  signature   text not null,              -- = upper(ticker||"|") + sort(keywords).join(",")；幂等去重键（代码侧生成）
  severity    integer,                    -- 预留阈值（Phase1 不启用；可空）
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  last_fired  timestamptz,               -- 最近一次触发时刻；cron 按 NEWS_COOLDOWN_MS（或复用 ALERTS_COOLDOWN_MS）节流
  -- 同一用户同一签名只保留最新一条；upsert onConflict=(user_id, signature) 幂等（见 pages/api/news-alerts.js）
  unique (user_id, signature)
);
create index if not exists news_alerts_user_id_idx on news_alerts (user_id);
create index if not exists news_alerts_active_idx on news_alerts (active);

-- ── 2. RLS（按 user_id 隔离；cron 用 service_role 绕过）───────────────────────────
alter table news_alerts enable row level security;
drop policy if exists "news_alerts_self" on news_alerts;
-- RLS 对齐 supabase/marketplace.sql 约定：开启 RLS（anon 默认无任何访问），写/读统一走 service_role。

-- ── 3. 可选：updated_at 自动维护 ────────────────────────────────────────────────
-- create or replace function set_updated_at() returns trigger as $$
-- begin new.updated_at = now(); return new; end; $$ language plpgsql;
-- create trigger news_alerts_touch before update on news_alerts
--   for each row execute function set_updated_at();