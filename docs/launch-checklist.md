# 价格告警 + Web Push 上线清单（可勾选 · 照着点）

> 这是「让价格告警在生产**真正定时触发**」的**进度跟踪清单**；原理/排错见 `docs/price-alerts-deploy.md`，
> 总流程见 `docs/LAUNCH_RUNBOOK.md` P2.5。
>
> **可以不做**：本清单是可选加料。网站已通过 CI 自动上线，不做这些也能正常访问。
> 告警功能 = 可选特性，不做不影响站点本身。

## 你的真实坐标
- 仓库：`https://github.com/weacond/weacondwebsite`
- 生产域名：`weacond.com`（CF Pages 项目 `weacondwebsite`；备用 `https://weacondwebsite.pages.dev`）
- 密钥页：`https://github.com/weacond/weacondwebsite/settings/secrets/actions`

## ⚠️ 这两步 AI 替你做不了（必须用你自己的账号登录）
- [ ] 第 1 步：6 个 GitHub Secrets（要你的 GitHub 账号）
- [ ] 第 2 步：Supabase 建表（要你的 Supabase 账号）

其余步骤 AI 已把代码/文件准备好，你只需点。

---

## 第 1 步 · 6 个 GitHub Secrets（约 5 分钟）
📍 打开 `https://github.com/weacond/weacondwebsite/settings/secrets/actions`
🔍 右边 `Repository secrets`，右上 `New repository secret`，逐个建（建完回列表点一次）：

| [ ] # | `Name` 里填 | `Value` 里填（值从哪来） |
|---|---|---|
| 1 | `VAPID_PRIVATE_KEY` | 终端跑 `node scripts/generate-vapid-keys.mjs`，复制输出 `VAPID_PRIVATE_KEY=` 后那串 |
| 2 | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | 同一次输出 `NEXT_PUBLIC_VAPID_PUBLIC_KEY=` 后那串 |
| 3 | `VAPID_SUBJECT` | 直接填 `mailto:你@你的域名`（别用 gmail/hotmail） |
| 4 | `ALERTS_CRON_SECRET` | 终端跑 `openssl rand -hex 32`（无则 `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`） |
| 5 | `ALPHA_VANTAGE_API_KEY` | `https://www.alphavantage.co/support/#api-key` 登录复制 API Key |
| 6 | `NEXT_PUBLIC_USE_WEB_PUSH` | 直接填 `true` |

⚙️ 建完 **push 一次到 main**，CI 自动挂载。
✅ 成了：列表里 6 个名字、`Value` 列都是小圆点。
💡 密钥 1 若部署报错，改用脚本输出里 `VAPID_PRIVATE_KEY_JWK=` 那行。

---

## 第 2 步 · Supabase 建表（约 1 分钟）
📍 开 `https://supabase.com/dashboard` → 你的项目。
🔍 左侧 `SQL Editor` → 右上 `New query`。
⚙️ 打开本地文件 **`supabase/price_alerts.sql`**，全选复制 → 粘进 → 点右上 `Forward`。
✅ 成了：下方出现 `Done.`；再去左侧 `Table Editor` 确认 `push_subscriptions` / `price_alerts` 两表在、RLS 开关绿（坑 B 的确认动作，SQL 已开启）。

---

## 第 2.5 步 · 本地一致性预检（配完密钥后，约 30 秒，**无网络、不泄密**）
⚙️ 终端：`npm run preflight:alerts`
✅ 成了：打印 🟢 体检通过。🔴 就照它打印的「下一步」补对应变量。
> 抓「看似配齐但功能其实不通」的静默失败（如 `USE_WEB_PUSH=true` 却缺 VAPID 公私钥 → 推送静默失效）。

---

## 第 3 步 · 配 Cron 触发器（约 5 分钟，**三选一**）
⚠️ CF Pages 本身没有「定时发一个外部 GET」的能力，故三选一（详见手册 §4）：

- [ ] **选项 A（推荐，零新基建，复用已有 CI）**：开 `.github/workflows/cron-alerts.yml`，改 2 处——
  ① `TARGET_URL` 的 `weacondwebsite.pages.dev` → `weacond.com`；
  ② 取消 `schedule:` 与其下 `cron:` 两行的行首 `#` 注释；然后 push 到 main。
  ✅ 几分钟内看 `https://github.com/weacond/weacondwebsite/actions` 的 `Cron Alerts` 每 5 分钟绿勾。
- [ ] **选项 B（CF 原生、最省心）**：`https://dash.qstash.io` 建订阅，URL 填
  `https://weacond.com/api/cron/alerts?token=<你的ALERTS_CRON_SECRET>`，Trigger 选 Schedule `0 */5 * * * *`。
- [ ] **选项 C（自包含、无第三方）**：`cd workers/cron-alerts && npx wrangler deploy && npx wrangler secret put CRON_SECRET`
  （值 = 第 1 步的 `ALERTS_CRON_SECRET`）。

**三选一，别全开。**

---

## 第 4 步 · 端到端验证（放量前必做，1 分钟）
⚙️ 终端：
```
npm run verify:alerts -- --url https://weacond.com --token 你的ALERTS_CRON_SECRET
```
✅ 成了：`✅ / 🟢 告警管线就绪`；再**用真实浏览器订阅一次、确认收到推送**，才算端到端通，然后才放量。

---

## 完成判据（全打勾才算上线）
- [ ] 6 个 Secrets 已在
- [ ] 两张表建好 + RLS 绿
- [ ] 本地 `preflight:alerts` 🟢
- [ ] Cron 触发器已配（A / B / C 之一）
- [ ] `verify:alerts` ✅ + 真实订阅收到推送

## 排错速查
- **cron 静默不触发**：token 必须用 `?token=` query（CF/托管 cron 设不了自定义 header）——已由 `lib/cronGuard.js` 修好。
- **改 secret 没生效**：push 一次 main，CI 的 `wrangler-action secrets:` 后紧接一次 `pages deploy` 会自动挂载（坑 A，无需手动进 CF Dashboard）。
- **想关告警**：把 `NEXT_PUBLIC_USE_WEB_PUSH` 改 `false` 重新部署（前端不再注册订阅；cron 仍跑但无端点、无副作用）。
