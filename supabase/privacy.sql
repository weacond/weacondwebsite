-- Supabase: 数据主体请求台账（GDPR/CCPA DSR；lib/privacyConsole.js 后台处理侧）
-- 在 https://supabase.com → 你的项目 → SQL Editor 执行（在 schema.sql / marketplace.sql 之后）。
--
-- 约定对齐 supabase/schema.sql + marketplace.sql：
--   public. 前缀 / gen_random_uuid / RLS 默认开启。
-- DSR 含 email + 自由文本（高敏 PII）：【不】创建 anon select 策略（防枚举 / 防 PII 泄漏）；
-- 读/写均走 service_role key（/api/admin/privacy 后台 + /api/privacy-request 落库），
-- 不暴露行级明细给匿名。

-- ── 1. 数据主体请求台账 ──
create table if not exists public.dsr_requests (
  id uuid default gen_random_uuid() primary key,
  type text not null
    check (type in ('access','correct','delete','export','withdraw')),  -- 与 lib/privacyRequest.js DSR_TYPES 一致
  email text not null,                                                  -- 请求者邮箱（高敏；仅 service_role 读）
  message text,                                                         -- 补充说明（已 2000 字封顶，见 lib/privacyRequest.js MAX_MESSAGE）
  source text not null default 'form'
    check (source in ('form','api','email','admin')),                  -- 请求来源渠道
  status text not null default 'open'
    check (status in ('open','in_progress','resolved')),               -- 与 lib/privacyConsole.js DSR_STATUSES 一致
  handled_at timestamptz,                                               -- 进入 in_progress/resolved 时记录
  handler_email text,                                                   -- 处理人（审核员）
  resolution_note text,                                                 -- 处理备注
  created_at timestamptz default now()
);

create index if not exists idx_dsr_status on public.dsr_requests(status);
create index if not exists idx_dsr_created on public.dsr_requests(created_at);
create index if not exists idx_dsr_type on public.dsr_requests(type);

alter table public.dsr_requests enable row level security;
-- 不创建 anon select 策略（防枚举 / 防 PII 泄漏）；写/读均走 service_role。
drop policy if exists "anon_read_dsr" on public.dsr_requests;