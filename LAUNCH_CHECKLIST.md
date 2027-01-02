# 上线行动清单（业主版）

生成：2026-12-24 · 波二十七 · 对照仓库真实状态核过（workflow 消费 17 secrets / 7 migration / deploy.yml / wrangler.toml）
规则：**【你】**= 必须你本人动手（身份验证 / 付款 / 第三方后台登录 / 密钥粘贴）；**【我】**= 我可直接做、不需额外授权。

## 现状（2027-01-01 实测 · 根因已收敛并修复）
- 网站**已上线**：weacond.com 与 weacondwebsite.pages.dev 均 HTTP 200
- **运行时空的根因（实证，非权限、非缺 secret）**：`wrangler-action@v3` 见到 `secrets:` 输入就强跑
  `wrangler secret bulk`（Workers 命令），在 Pages 项目上被 wrangler 拒绝
  （日志原话 "For Pages, please run `wrangler pages secret bulk` instead" + exit 1），
  再叠加 `continue-on-error: true` 把失败掩成绿色 → GitHub secrets 配得再全，运行时永远为空、job 却 success。
  证据：deploy-worker job 日志 2027-01-01T10:03:58。
- **已修复**：deploy.yml 第 2 步改直调 `wrangler pages secret bulk`（stdin 喂 jq 生成的 JSON），
  并取消 continue-on-error（写密钥失败 = job 失败）；运行时白名单补 `NEXT_PUBLIC_SUPABASE_URL/ANON` +
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY`（edge 服务端也读这三个名字，只烘焙不进运行时会让服务端读到 undefined）。
- 缺的 6 个 GitHub secret（VAPID_PRIVATE_KEY / VAPID_SUBJECT / ALPHA_VANTAGE_API_KEY / ALERTS_CRON_SECRET /
  NEXT_PUBLIC_VAPID_PUBLIC_KEY / NEXT_PUBLIC_USE_WEB_PUSH）**已由我经 API 补入**（sealed box 加密，
  语义核自 libsodium 官方文档 + RFC 7693 向量 + 往返自测）→ verify-secrets 转绿。
- **Pages 的 secret 改动只在下次部署生效**：补完 secret 后必须再跑一次 Deploy（已用 workflow_dispatch 复跑）。
- 实测爬升：configured 2 → 10（10 件白名单写入成功，日志 "✨ 10 secrets successfully uploaded"）；
  blockersMissing 12 → 5；剩余 5 个 blocker 中 3 个（Supabase URL/anon、VAPID 公钥）由白名单补跑消掉，
  预期落到 2 = Stripe 服务端/前端密钥（GitHub 现值为占位/测试值，`isSet` 按设计拒 `sk_test_`/`pk_test_`）。
- **2027-01-01 终态核实**：运行时已 100% 接通——`POST /api/checkout` 探针返回 `Missing bookSlug or email`
  而非 `Stripe not configured`，证明 `STRIPE_SECRET_KEY` 已在运行时（服务端可跑）。
  configured 停在 10 的原因：GitHub 侧 Stripe 两件是 **test mode 值**（`sk_test_`/`pk_test_`）+
  `STRIPE_WEBHOOK_SECRET` 是占位 `whsec_placeholder`，审计 `isSet` 按设计拒测试值/占位值（防「配了假密钥上线」）。
  **这是审计的诚实行为，不是故障。** 真值到位后 configured 会自行爬到 ~15、blockers 清零。
- 当前唯一人工依赖 = **Stripe 账号**：注册 → Developers 拿 `pk_test_`/`sk_test_`（test 开箱即用，不等 SSM）
  → 建 webhook endpoint（阶段 3）拿 `whsec_` → 三个值给我（或写进 `.env.local` 告诉我），我 API 写入 + 复跑部署。

## 阶段 0 · 决策（1 分钟）
- [ ] 【你】SSM 名字类型：**Trade Name「Weacond」**（RM60/年，对外打品牌推荐）vs **Personal Name**（RM30/年）。两条路步骤完全相同。

## 阶段 1 · 账号与凭据（可并行，无互相依赖）
**SSM**（步骤见会话内上一消息 / 官方 ezBiz 指南）：
- [ ] 【你】SSM4U → ezBiz 注册并验证券户（MyKad 实名）
- [ ] 【你】New Business Registration → 填表 → 信用卡/FPX 付款 → **90 天内下载证书** → 打印张贴营业场所
**Stripe**：
- [x] 【你】dashboard.stripe.com 注册（Malaysia / sole proprietor）；**test mode 开箱即用，不等 SSM**（2027-01-01 完成，沙盒）
- [x] 【你】Developers → API keys：复制 `pk_test_` / `sk_test_` → 填阶段 2 表 #5 / #13（**2027-01-01 用户贴值，我已 API 写入，HTTP 204 ×2；部署 run 53169675625 后实测 `POST /api/checkout` → 200 + `cs_test_` 会话 URL**）
- [ ] 【你】（SSM 证书到手后）live onboarding：证书 + MyKad + 本地银行账户（**个人账户即可**）→ 审核 → live keys
**Cloudflare**：
- [x] ~~Account ID / API token~~ 已在 GitHub 且生效（deploy + R2 sync 通过），勿重贴
- [x] 旧 token 已定位：部署用**最下面那把 weacondwebsite build token**（用户确认）
- [x] ~~加权限~~ 已排除：token 已含 **Workers Scripts: Edit**（用户实证）+ Pages（deploy 成功实证）→ **CF 无需任何改动**；若曾误勾额外权限框，× 关闭不保存即可
- [x] ~~【你】R2 确认双桶存在~~（**2027-01-02 我已 API 实证**：list buckets 200，`weacond-public` 78 objects / `weacond-private` 125 objects，分页全量清点；私有桶含 `content/*.md` 全文 → 全文早已由本地 `uploadR2.mjs` 同步过，非 CI）
**Supabase**：
- [x] ~~【你】SQL Editor 按序跑 7 个 migration~~（**2027-01-01 我实测已跑过**：service-role key 经 PostgREST 探测 13/13 表全部 200；列级抽查 purchases/subscriptions/strategy_sales/push_subscriptions/dsr_requests/support_tickets 关键列全部 OK。无需再跑）
- [ ] 【你】Settings → API → **删除泄漏的 PAT**（清理遗留）
**Email**：
- [ ] 【你】CF dashboard 确认 Email Routing 开启、目的地 `weacond@gmail.com`
**已有值、只需粘贴**（.env.local / .env.vapid.local）：Alpha Vantage、Supabase URL/anon/service、VAPID 三件、R2 三件。

## 阶段 2 · GitHub Secrets（17 项 · repo → Settings → Secrets and variables → Actions）
| # | Secret | 来源 | 状态 |
|---|---|---|---|
| 1 | ALERTS_CRON_SECRET | .env.local（openssl rand -hex 32） | **我已 API 补入（2027-01-01）** |
| 2 | ALPHA_VANTAGE_API_KEY | .env.local | **我已 API 补入** |
| 3 | CF_ACCOUNT_ID | 已在 GitHub | **勿重贴** |
| 4 | CLOUDFLARE_API_TOKEN | 已在 GitHub | **勿重贴** |
| 5 | NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY | Stripe test pk_test_ | **我已 API 写入（2027-01-01，pk_test_）** |
| 6 | NEXT_PUBLIC_SUPABASE_ANON_KEY | .env.local | 已在 GitHub |
| 7 | NEXT_PUBLIC_SUPABASE_URL | .env.local | 已在 GitHub |
| 8 | NEXT_PUBLIC_USE_WEB_PUSH | .env.local | **我已 API 补入** |
| 9 | NEXT_PUBLIC_VAPID_PUBLIC_KEY | .env.local | **我已 API 补入** |
| 10 | R2_ACCOUNT_ID | .env.local | 已在 GitHub |
| 11 | R2_API_TOKEN | .env.local | **2027-01-02 我重写入**：原值在 CI 报 401（r2-gate failure 根因），已用 .env.local 有效值 `gh secret set` 覆盖，r2-gate 复跑 → success |
| 12 | R2_PUBLIC_URL | .env.local | 已在 GitHub |
| 13 | STRIPE_SECRET_KEY | Stripe test sk_test_ | **我已 API 写入（2027-01-01，sk_test_）** |
| 14 | STRIPE_WEBHOOK_SECRET | 阶段 3 建 endpoint 后生成 | **后置** |
| 15 | SUPABASE_SERVICE_ROLE_KEY | .env.local | 已在 GitHub |
| 16 | VAPID_PRIVATE_KEY | .env.local | **我已 API 补入** |
| 17 | VAPID_SUBJECT | .env.local | **我已 API 补入** |

→ 你**不需要再贴任何 secret**：12 个预填值已在 GitHub（6 个我经 API 补、6 个原本就在）；只剩 #5 / #13 两个 Stripe key 等你注册后落值（你贴值或告诉我放哪，我 API 写入 + 复跑部署）。**任何 secret 改动后必须复跑一次 Deploy 才进运行时**（Pages 特性，2027-01-01 实证）。

## 阶段 3 · 部署与 Webhook
- [x] 【我】push + Deploy 自动触发（2027-01-01 复跑 3 轮：根因修复 / 白名单补名 / 密钥写入生效）
- [x] 【我】核 Actions 绿 + curl `https://weacondwebsite.pages.dev/api/launch-check` 冒烟（configured 2→10）
- [x] 【你】Stripe → Webhooks → Add endpoint（2027-01-01 完成）：`https://weacondwebsite.pages.dev/api/checkout/webhook` → `whsec_` 我已 API 写入（HTTP 204）+ 部署（run 53171817271）。**过程中发现并修复端点 500**：`webhook.js` 是最后一条没包 `toEdge` 的 edge 路由（CF 下 `res.status().json()` 抛错 → 500），commit `2c819f9` 修复；实测假签名 400 / 缺签名头 400 / GET 405 全部正确。⚠️ 绑自定义域名后需在 Stripe 替换 endpoint URL
- [ ] 【我】test mode 端到端：checkout → webhook 验签 → payment.success 权益 → 下载解锁 → 幂等 resend
- [ ] 【你】（可选）绑自定义域名：Pages → Custom domains，按提示在 CF 改 DNS

## 阶段 4 · 换 Live（依赖：SSM 证书）
- [ ] 【你】live 审核：证书 + MyKad + 银行账户 → 过审后 #5 / #13 换 live keys + 建 live webhook endpoint → 触发部署
- [ ] 【我】重跑 /tmp/audit.mjs → blockers 3→0；端到端套件再跑一轮

## 阶段 5 · 清理与遗留（多为我的活）
- [x] ~~【我】r2-gate 红灯排查~~（**2027-01-02 已修**：根因 = GitHub secret `R2_API_TOKEN` 值无效（CF API 401），非缺桶；本地 `.env.local` 同值有效。已 `gh secret set` 覆盖 + rerun 失败 job → r2-gate **success**，CI 日志「✅ 两桶就绪」）
- [ ] 【我】R2 双桶确认存在后：取消 wrangler.toml `[[r2_buckets]]` 注释 + 删 r2-gate continue-on-error（恢复硬门禁）——**桶已确认存在（上行），但按 2027-01-01 计划此步随「绑域名」批次一起做**
- [ ] 【我】`sync-private-r2` job 是**结构性死代码**：`private/` 在 .gitignore（L36）→ CI checkout 永远没有全文 → 该 job 只会走「目录不存在，跳过」分支（run 53173103068 实证：success 但零上传）。全文同步的唯一真实路径 = 本地 `node scripts/uploadR2.mjs`。待决：删 job / 改成本地提醒 / 保留现状（已在 deploy.yml 加注释）
- [ ] 【我】signals-free 合规文案终稿（依赖你确认免费化边界）
- [ ] 【你】Cloudflare Zero Trust → 免费 ebook 的 Public access URL（或告知期望形态，我评估替代）
- [ ] 未来批次：真正 MYR 结算 + FPX（你定 MYR 价位后我做双币种价格表）

## 已完成（无需动作）
- 仓库 + 推送链（origin `weacond/weacondwebsite` main）；deploy.yml / ci-preflight / cron workflow 在位
- VAPID 密钥对已生成；波二十七货币显示层 + 支付方式文案诚实化（3320 tests / lint / build 全绿）