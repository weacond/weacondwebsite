# Weacond — Agent 事实卡

> 维护纪律：摩擦驱动（同一错误发生两次才加一行）；行数预算 ≤60 行；
> 可漂移的数字不写死在本文件——需要数字时指向真源（PLAN.md / 代码）。

## 业主与法务事实（2026-12-23 经用户批准自 chat workspace AGENTS.md「用户档案」迁入；原记录指令 2026-12-10）

- 本项目业主是**马来西亚人**。
- 影响（详见 `PLAN.md`「波二十补遗」）：
  1. 收款走 Stripe Malaysia 直连（本地卡/FPX 3% + RM1.00，国际卡 +1%，提现 T+7 到马来西亚银行账户）；**不需要** US LLC / Creem / Paddle 绕道；现有 Stripe 集成代码零改码。
  2. 法务辖区 = 马来西亚 SC（CMSA 2007）：收费提供买卖点建议属持牌业务，免责声明不豁免——付费信号产品需改商业模式（工具付费可以，建议收费不行）。
  3. 部署目标 = Cloudflare Pages（Vercel Hobby ToS 禁商用，PLAN.md 已核验）。
  4. 大陆市场：不 targeted、不做人民币定价（证监会口径风险仍在，与业主国籍无关）。
  5. 主体/税务默认路径：SSM 独资 → LHDN 营业税务档（Form B，0–30% 累进，课税所得 ≤RM35k 实际趋近零税负）；e-Invoice 当前豁免（官方 ≤RM1M；第三方报道 2026-09 起 ≤RM3M，待核），有收入起保留账目。
  6. 策略市场用 Stripe Connect：马来西亚可用，但跨境 application fee 受限（马来平台不可对非马来卖家交易抽成）→ 市场早期不收交易抽成或只服务马来卖家。

## 指针
- 跟踪 / 决策记录：本目录 `PLAN.md`
- 用户档案原始出处：`/Users/kendrick/.cline/data/workspaces/chat/AGENTS.md`「用户档案」节（2026-12-23 已迁出，现仅留指针）