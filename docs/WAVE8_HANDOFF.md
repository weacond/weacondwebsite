# 波八交接文档（客服工单系统）— 2026-12-09

> 用途：Phase 1 MVP「客服工单」代码侧完结的交接备忘。约定沿用 DEV_HANDOVER.md §2 五条核心约定
> （纯函数核心 + 单一事实源 + fail-closed + 诚实降级 + 改源必同步回归测试），本波全部继承。

## 基线（全部实测验证，非声称）
- node 测试 **3090/3090**（含新增 `tests/supportTicket.test.mjs` **38 用例**：lib 纯函数 + 两路由契约）
- e2e 全量 **434/434**（30.8s；= 波七 427 + a11y 2 + i18nEn 2 + `e2e/support.spec.mjs` 3；
  新路由 `/support`、`/admin/tickets` 经 `e2e/routeInventory.mjs` **自动**纳入 a11y/i18nEn EN 零 CJK 全量扫）
- lint 0（--max-warnings 0）· `auditHardcodedCjk` **CLEAN（180 files）** · `next build` EXIT 0
- `public/sitemap.xml` 已再生成（**125 条 URL**，含 /support；`npm run generate:sitemap`）

## 新增文件（9）
| 文件 | 作用 |
|---|---|
| `supabase/support_tickets.sql` | `support_tickets` 表 + RLS（**第 6 个迁移，在 privacy.sql 之后跑**） |
| `lib/supportTicket.js` | 用户侧纯核心：校验/归一化/构造/i18n（6 类别；MAX_SUBJECT=200、MAX_MESSAGE=4000） |
| `lib/supportConsole.js` | 后台侧纯核心：状态机 open→in_progress→resolved + 列表映射；maskEmail **复用** privacyConsole（不重复实现） |
| `pages/api/support.js` | POST 创建（限流 10/min → 422 → 日志台账 → service_role 落库回 uuid 编号 → 202 不含 PII）；GET 我的工单（resolveEmail；未登录 401；无库 dev:true 空列表） |
| `pages/api/admin/tickets.js` | 后台：ADMIN_EMAILS fail-closed + 列表默认脱敏/状态×类别过滤 + POST 状态机（与 admin/privacy.js 同构） |
| `pages/support.js` | 用户页：表单 + 我的工单（未登录/dev/空 三分支诚实降级；persisted:false 必附演示披露） |
| `pages/admin/tickets.js` | 审核台：仅渲染合法转移按钮；prompt 取消（null）必须中止（波六教训） |
| `tests/supportTicket.test.mjs` | 38 用例（lib + 两路由：405/422/429/202 无 PII/401/404/状态机四分支/dev 降级） |
| `e2e/support.spec.mjs` | 3 行为契约：首屏表单 / 提交必有反馈 / 未登录登录引导 |

## 同步修改（单一事实源 + 护栏，10 文件）
- `pages/admin/index.js`：第 5 控制台卡片（/admin/tickets，双语字典）
- `pages/contact.js`：底部「提交客服工单」入口链接；`components/Footer.js`：legal 栏 + Support 链接（双语）
- `lib/sitemap.js`：CORE_ROUTES += /support（0.4/monthly）→ `public/sitemap.xml` 再生成
- `scripts/checkDeploy.mjs` FILES 第 6 条 + `tests/deploy/checkDeploy.test.mjs` 必需清单同步
- `scripts/smoke.mjs` SMOKE_ROUTES：`/support`（page,200）+ `/api/admin/tickets`（guard,[401,403]）
- `tests/privateNoindex.guard.test.mjs`：PRIVATE_PAGES += `pages/admin/tickets.js`
- `docs/DEV_HANDOVER.md`：§3 六个 SQL 迁移（含执行顺序）、§4 接口面 ~40（后台 +tickets、用户/反馈 +support）

## 上线动作（你侧，无新必需密钥）
1. Supabase SQL Editor 按序跑 6 个迁移，**`support_tickets.sql` 排第 6**（privacy.sql 之后）。
2. 可选 env 覆写：`SUPPORT_TICKET_RATE_LIMIT_PER_MIN`（默认 10）、`ADMIN_TICKETS_RATE_LIMIT_PER_MIN`（默认 20）。
3. 审核台操作者邮箱须在 `ADMIN_EMAILS` 白名单（与既有 4 控制台同一名单，fail-closed）。

## 已知边界（诚实声明，非缺陷）
- 限流 per-isolate 内存桶（全站现状，DEV_HANDOVER §2.2）；全局限流待 CF WAF（上线后项）。
- 工单为**单轮**模型：resolution_note 一次处理备注；多轮对话不在波八范围。
- 无邮件通知管道（站内本无面向访客的邮件后端——与 /contact mailto 同一诚实边界）。
- `e2e/support.spec.mjs` 用例②假设 `.env.local` **未配真实 Supabase 凭证**（当前仓库现状）；
  若日后配真凭证，该用例会真实落库——届时应把断言改为 persisted 分支核对，避免污染数据。

## 本波教训（新增）
- `buildSupportTicket` 与 `buildPrivacyRequest` 同构：**直接返回记录本体**（无 `{record}` 包装）。
  路由侧别按 nps 的 `built.record` 写——本波踩中一次（202 分支 TypeError），当天修复并被 38 用例锁死。
- 新增 indexable 页面必须同步 `lib/sitemap.js` CORE_ROUTES + `npm run generate:sitemap`，
  否则 `§sitemap{consistency}` 三方一致守卫红（本波实测抓回，勿跳过）。