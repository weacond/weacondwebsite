-- Supabase: 创作者生态 / 策略市场（手册 §8）+ NPS 落库（§7/§10）
-- 在 https://supabase.com → 你的项目 → SQL Editor 执行（在 schema.sql 之后）。
-- 约定对齐 supabase/schema.sql：public. 前缀 / gen_random_uuid / RLS 默认开启且不给 anon select
-- （防枚举）/ 写走 service_role key 绕过 RLS / 读取走 SECURITY DEFINER 函数（只回字段、不暴露行级明细）。
-- 分润与 lib/marketplace.js 一致：整数美分 + 余数归平台，保证 平台+创作者+推广者 守恒。

-- ── 1. 创作者策略投稿（审核状态机：submitted→pending→approved/rejected/offlined）──
create table if not exists public.strategy_submissions (
  id uuid default gen_random_uuid() primary key,
  creator_email text not null,
  strategy_name text not null,
  category text not null default 'other',
  risk_level text not null default 'medium'
    check (risk_level in ('low','medium','high','very-high')),   -- 上架准入：须标风险等级
  description text,
  assumptions text[] default '{}',                                -- 上架准入：回测假设清单（非空）
  backtest jsonb,                                                 -- {sharpe, maxDD, winRate, trades, ...}（≥1 笔样本）
  similarity_score numeric,                                       -- 抄袭检测相似度（≥0.85 进人审）
  status text not null default 'submitted'
    check (status in ('submitted','pending','approved','rejected','offlined')),
  review_note text,
  reviewer_email text,
  submitted_at timestamptz default now(),
  reviewed_at timestamptz
);

create index if not exists idx_strategy_status on public.strategy_submissions(status);
create index if not exists idx_strategy_creator on public.strategy_submissions(creator_email);
-- 幂等：同一创作者同一策略名重提即覆盖（审核后台 upsert 用）
create unique index if not exists uq_strategy_creator_name
  on public.strategy_submissions(creator_email, strategy_name);

alter table public.strategy_submissions enable row level security;
-- 不创建 anon select 策略：公开列表经 list_approved_strategies() 只读「已批准」的脱敏字段。
drop policy if exists "anon_read_submissions" on public.strategy_submissions;

-- ── 2. 分润结算台账（§8 分润计算/结算/争议仲裁；月结 T+30）──
create table if not exists public.strategy_revenue_ledger (
  id uuid default gen_random_uuid() primary key,
  strategy_id uuid not null references public.strategy_submissions(id) on delete cascade,
  cycle text not null,                                 -- 结算周期，如 '2026-11'
  gross_cents int not null default 0,
  platform_cents int not null default 0,
  creator_cents int not null default 0,
  promoter_cents int not null default 0,
  settlement_status text not null default 'pending'
    check (settlement_status in ('pending','paid','disputed','reversed')),
  settlement_due_at timestamptz,                       -- 月结 T+30（见 lib/marketplace.js settlementDueAt）
  created_at timestamptz default now()
);
create index if not exists idx_ledger_strategy on public.strategy_revenue_ledger(strategy_id);
create index if not exists idx_ledger_cycle on public.strategy_revenue_ledger(cycle);
-- 幂等：每策略每周期一行
create unique index if not exists uq_ledger_strategy_cycle
  on public.strategy_revenue_ledger(strategy_id, cycle);
alter table public.strategy_revenue_ledger enable row level security;

-- ── 2b. 策略销售事件（§8 分润收入源；feed → buildSettlementRows → strategy_revenue_ledger）──
-- 每笔策略销售落一行；结算时按周期聚合成 items（毛收入 + 笔数=salesTier），喂 lib/marketplace.js。
-- 退款用 sale_type='refund'（金额记负冲销）；幂等键 stripe_payment_id（重放/对账不重复计）。
create table if not exists public.strategy_sales (
  id uuid default gen_random_uuid() primary key,
  strategy_id uuid not null references public.strategy_submissions(id) on delete cascade,
  email text not null,                                 -- 买家（脱敏外不外露；service_role 内读）
  amount_cents int not null default 0,                 -- 该笔毛收入（整数美分；退款记负）
  sale_type text not null default 'one_time'
    check (sale_type in ('one_time', 'subscription', 'refund')),
  stripe_payment_id text,                              -- 幂等键（可空：手动录入时为空）
  created_at timestamptz default now()                 -- 销售发生时间（按此归结算周期）
);
create index if not exists idx_strategy_sales_strategy on public.strategy_sales(strategy_id);
create index if not exists idx_strategy_sales_created on public.strategy_sales(created_at);
-- 幂等：同一 stripe_payment_id 只记一笔（手动录入留空 → 不触发唯一约束）
create unique index if not exists uq_strategy_sales_stripe
  on public.strategy_sales(stripe_payment_id) where stripe_payment_id is not null;
alter table public.strategy_sales enable row level security;
-- 不创建 anon select 策略（防枚举）；写走 service_role（webhook / 后台），读取在 service_role 端聚合。

-- ── 3. NPS 反馈（§7 留存 / §10 KPI；/api/nps → 可选 NPS_SINK_URL 落库）──
create table if not exists public.nps_responses (
  id uuid default gen_random_uuid() primary key,
  score smallint not null check (score between 0 and 10),
  classification text not null default 'unknown'
    check (classification in ('promoter','passive','detractor','unknown')),
  lang text default 'zh',
  reason text,
  created_at timestamptz default now()
);
create index if not exists idx_nps_classification on public.nps_responses(classification);
alter table public.nps_responses enable row level security;
-- 写走 service_role（/api/nps 转发）；读取经 nps_value() 聚合，不暴露行级明细。
drop policy if exists "anon_read_nps" on public.nps_responses;

-- ── 4. 读取函数（SECURITY DEFINER；anon 可调用、只回字段/聚合，不暴露行级明细）──

-- 4a. 已批准策略的公开列表（脱敏：不含 creator_email / review_note；从 backtest jsonb 取指标）
create or replace function public.list_approved_strategies()
returns table (
  id uuid,
  strategy_name text,
  category text,
  risk_level text,
  description text,
  sharpe numeric,
  max_dd numeric,
  win_rate numeric,
  trades int
)
language sql
security definer
set search_path = public
as $$
  select
    s.id,
    s.strategy_name,
    s.category,
    s.risk_level,
    s.description,
    (s.backtest ->> 'sharpe')::numeric as sharpe,
    (s.backtest ->> 'maxDD')::numeric as max_dd,
    (s.backtest ->> 'winRate')::numeric as win_rate,
    (s.backtest ->> 'trades')::int as trades
  from public.strategy_submissions s
  where s.status = 'approved';
$$;

-- 4b. 某创作者查自己某策略的审核状态（只回状态字段，不暴露他人 / 明细）
create or replace function public.get_submission_status(p_email text, p_name text)
returns text
language sql
security definer
set search_path = public
as $$
  select status
  from public.strategy_submissions
  where creator_email = p_email and strategy_name = p_name
  order by submitted_at desc
  limit 1;
$$;

-- 4c. NPS 值（§10 KPI）：(推荐者% − 贬损者%)，范围 [−100,100]；无数据 → null
create or replace function public.nps_value()
returns int
language sql
security definer
set search_path = public
as $$
  select round(
    100.0 * (
      count(*) filter (where score between 9 and 10)
      - count(*) filter (where score between 0 and 6)
    )::numeric / nullif(count(*)::numeric, 0)
  )::int
  from public.nps_responses;
$$;

-- 4d. 分润计算（与 lib/marketplace.js 守恒：整数美分 + 余数归平台）
--     阶梯：starter 50/30/20 · growing 45/35/20 · top 40/40/20（promoter 恒 0.2）。
--     service_role 在结算时按 gross_cents + tier 调用，结果写入 strategy_revenue_ledger。
create or replace function public.compute_revenue_split(p_gross_cents int, p_tier text default 'starter')
returns table (platform_cents int, creator_cents int, promoter_cents int)
language sql
security definer
set search_path = public
as $$
  with splits as (
    select
      p_gross_cents as gross,
      case p_tier
        when 'growing' then round(0.35 * p_gross_cents)::int
        when 'top'     then round(0.40 * p_gross_cents)::int
        else round(0.30 * p_gross_cents)::int
      end as creator_cents,
      round(0.20 * p_gross_cents)::int as promoter_cents
  )
  select
    (gross - creator_cents - promoter_cents) as platform_cents,  -- 余数归平台 → 守恒
    creator_cents,
    promoter_cents
  from splits;
$$;

