# 文档索引（Docs Index）

> 全局主计划以根目录 `PLAN.md` 为唯一事实来源；本索引汇总其余文档。最后更新：2026-12-10（波十九：付费权益兑现审计 `docs/PROMISE_AUDIT.md` + 三处空头发票修复 + `lib/signalExport.js` 兑现「导出表格」，PLAN.md 附录 N；此前：波十八 Phase E：落地页重定位 + 信任脊柱 + 商业方案 `docs/BUSINESS_PLAN.md`，PLAN.md 附录 M；此前：Phase B 数据层落地 `supabase/signal_ledger.sql` + `lib/ledgerStore.js` + 结算 cron + 数据源选型 `docs/PHASEB_PLAN.md`，附录 J；信号账本防篡改哈希链 `lib/ledgerChain.js`，附录 I）。

## 速览 / 总入口（30 分钟，先读这份）
- [docs/PROJECT_BRIEF.md](PROJECT_BRIEF.md) — **工程师级速览 / 总入口**：产品 → 架构 → 代码布局 → 子系统 →
  5 约定 → 数据层 → 接口面 → 跑/测/部署 → 红线 → 现状/余下 → 续作。**新人 30 分钟上手先看这份。**
  它是**速览快照（非事实来源）**：数字为时点快照，冲突时以 `PLAN.md` / `DEV_HANDOVER.md` 为准；过期用其顶部刷新命令重算。

## 顶层（根目录）
- [README.md](../README.md) — 项目架构速览（托管 / 存储 / 认证 / 收款 / 本地 AI / CI）。
- [PLAN.md](../PLAN.md) — **主计划 / 单一事实来源**。文档冲突时以此为准。

## 交接 / 续作（新接手者先看）
- [docs/DEV_HANDOVER.md](DEV_HANDOVER.md) — **开发者交接 / 续作手册**：架构速览 · 5 条核心约定 · 数据层 ·
  接口面 · 「有意为之」状态 · 命令 · 踩过的坑 · 各域入口 · 下一步。**接他人继续开发先看这份。**
- [docs/FINAL_LAUNCH_CHECKLIST.md](FINAL_LAUNCH_CHECKLIST.md) — **最终上线清单（可勾选）**：BLOCKER / 推荐 / 可选 /
  CI Secrets / cron / 真机，严重度取自 `lib/launchReadiness.js`。
- [docs/launch-checklist.md](launch-checklist.md) — 价格告警 + Web Push 上线进度清单（专题，非总清单）。
- [docs/FUTURE_DIRECTION.md](FUTURE_DIRECTION.md) — **定位转向与开发书（2026-12-09）**：「可验证的期权收入平台」定位 +
  市场调研证据 + Phase A–G 路线图（含验收标准）+ 砍掉清单 + KPI。**决定下一波方向前先看这份。**
- [docs/FEASIBILITY_AI_TREND_2026-12.md](FEASIBILITY_AI_TREND_2026-12.md) — **AI 趋势产品可行性计算（2026-12-16，波二十四）**：
  「搜集消息→AI 趋势分析」模式三支柱定量计算（有效性/成本/合规）+ 营收测算 + 判词。
  结论：付费趋势信号产品双重不可行（盲测实证净收益≈0 + SC 持牌要件）；免费信息
  漏斗有条件可行（=波二十一默认方案）。**再提「AI 信号/趋势产品」前先看这份。**
- [docs/PHASEB_PLAN.md](PHASEB_PLAN.md) — **Phase B 数据层方案（2026-12-10）**：期权/行情数据源选型对比（2026-12 调研，
  结论 = 零新增成本）+ 发行→结算→链→锚点管道架构 + schema 摘要 + 诚实不变量 + 门禁清单。**动数据层前先看这份。**
- [docs/BUSINESS_PLAN.md](BUSINESS_PLAN.md) — **商业方案（2026-12-10，波十八）**：定位 → 目标用户 → 信任基础设施 →
  变现阶梯 → KPI → 风险清单 R1–R4 → R4 发行预注册清单（用户侧一次性待办）。**谈钱/谈风险前先看这份。**
- [docs/PROMISE_AUDIT.md](PROMISE_AUDIT.md) — **付费权益兑现审计（2026-12-10，波十九）**：定价页 5 档 × 29 项权益
  逐条核对全站实体；三处空头发票已修（社区访问/VIP社群/复制交易）+「导出表格」兑现
  （`lib/signalExport.js` + /signals 导出按钮）+ SLA 悬空 VIP 引用全部绑定 ProQuant。**改定价页或新增付费权益前先看这份。**

## 规划子手册（docs/plans/）
以下文件由 `PLAN.md` 合并取代，保留作细节参考；**冲突时以 `PLAN.md` 为准**。

- [docs/LAUNCH_RUNBOOK.md](LAUNCH_RUNBOOK.md) — **上线总账（你/外部账号要做的唯一完整清单，可勾选）**：P0 阻断（R2/Supabase/Stripe + GitHub Secrets）/ P1 合规 / P2 可选 / 测试→生产 / 冒烟。**先看这份。**
- [docs/plans/START_HERE.md](plans/START_HERE.md) — 快速上手。
- [docs/plans/GUIDE.md](plans/GUIDE.md) — 操作指南（快速版）。
- [docs/plans/EXECUTION_PLAN.md](plans/EXECUTION_PLAN.md) — 执行手册：手册模块 → 真实平台 → 现有代码 → 下一步动作映射。
- [docs/plans/EBOOK_PLAN.md](plans/EBOOK_PLAN.md) — 电子书商城上线子手册。
- [docs/plans/DEPLOY.md](plans/DEPLOY.md) — 部署清单（`npm run check:deploy` 会引用此路径）。
- [docs/plans/OAUTH_GOOGLE.md](plans/OAUTH_GOOGLE.md) — 第三方登录（Google/GitHub/Apple）配置指南（启用按钮 + 跳转 URI + 排错）。
- [docs/plans/SETUP_GUIDE.md](plans/SETUP_GUIDE.md) — **新手配置指南（照点拿密钥）**：把 `.env.local` 占位符换成真值（Supabase/Google/Stripe/R2/站点地址），全程免费。

## 接口 / Endpoints
- [docs/mcp.md](mcp.md) — Weacond MCP 端点集成指南（端点 / 协议 / 鉴权 / 限流 / 64 个工具 / 双运行时）。公开双语文档：<https://weacond.com/mcp>。

## 其它
- [docs/cost.md](cost.md) — **成本模型**：各服务免费档阈值 + 升级触发线 + 阶段估算（现在 ≈ \$0–2/月）；运维/预算参考。
- [docs/pricing-standalone.html](pricing-standalone.html) — 定价页独立 HTML。
