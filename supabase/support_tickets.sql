-- Supabase: 客服工单台账（Phase 1 MVP「客服工单」；用户侧 /support + 后台 /admin/tickets）
-- 在 https://supabase.com → 你的项目 → SQL Editor 执行（在 privacy.sql 之后）。
--
-- 约定对齐 supabase/privacy.sql：
--   public. 前缀 / gen_random_uuid / RLS 默认开启。
-- 工单含 email + 自由文本（PII）：【不】创建 anon select 策略（防枚举 / 防 PII 泄漏）；
-- 读/写均走 service_role key（/api/support 落库 + /api/admin/tickets 后台），
-- 用户侧「我的工单」按 resolveEmail 解析的服务端真实 email 过滤，绝不暴露行级明细给匿名。

-- ── 1. 客服工单台账 ──
create table if not exists public.support_tickets (
  id uuid default gen_random_uuid() primary key,
  email text not null,                                                  -- 提交者邮箱（高敏；仅 service_role 读）
  category text not null
    check (category in ('product','billing','data','bug','partnership','other')),  -- 与 lib/supportTicket.js TICKET_CATEGORIES 一致
  subject text not null,                                                -- 主题（200 字封顶，见 lib/supportTicket.js MAX_SUBJECT）
  message text,                                                         -- 详情（4000 字封顶，见 lib/supportTicket.js MAX_MESSAGE）
  source text not null default 'form'
    check (source in ('form','api','email','admin')),                   -- 提交来源渠道（与 dsr_requests 同款枚举）
  status text not null default 'open'
    check (status in ('open','in_progress','resolved')),                -- 与 lib/supportConsole.js TICKET_STATUSES 一致
  handled_at timestamptz,                                               -- 进入 in_progress/resolved 时记录
  handler_email text,                                                   -- 处理人（审核员）
  resolution_note text,                                                 -- 处理备注
  created_at timestamptz default now()
);

create index if not exists idx_tickets_status on public.support_tickets(status);
create index if not exists idx_tickets_email on public.support_tickets(email);   -- 「我的工单」按 email 过滤
create index if not exists idx_tickets_created on public.support_tickets(created_at);
create index if not exists idx_tickets_category on public.support_tickets(category);

alter table public.support_tickets enable row level security;
-- 不创建 anon select 策略（防枚举 / 防 PII 泄漏）；写/读均走 service_role。
drop policy if exists "anon_read_tickets" on public.support_tickets;