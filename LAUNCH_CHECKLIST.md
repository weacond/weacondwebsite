# 上线行动清单（业主版）

生成：2026-12-24 · 波二十七 · 对照仓库真实状态核过（workflow 消费 17 secrets / 7 migration / deploy.yml / wrangler.toml）
规则：**【你】**= 必须你本人动手（身份验证 / 付款 / 第三方后台登录 / 密钥粘贴）；**【我】**= 我可直接做、不需额外授权。

## 现状（2026-12-24 实测，修正本清单旧版前提）
- 网站**已上线**：weacond.com 与 weacondwebsite.pages.dev 均 HTTP 200，生产 build = `2e56479`
- 但 Cloudflare 运行时是**空的**：线上 `/api/launch-check` = configured 2/23、blockersMissing 12
- GitHub 已配且生效（硬证据=无软门禁的 deploy-worker success）：`CF_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN`
- R2 双桶真实存在（上波 151 对象上传验证）；但 R2 secret 对**是否在 GitHub 未证**（sync job 是 continue-on-error 软门禁，success 结论不算证据）→ 列入粘贴清单覆盖贴
- 运行时空的根因（2026-12-24 收敛）：部分 secret 在 GitHub 就缺（verify-secrets failure）→ 写运行时密钥那步在 continue-on-error 软门禁下中途 abort。**权限说已排除**：用户 Cmd+F 实证底部 build token 已含 **Workers Scripts: Edit**（Pages 由 deploy 成功实证）
- verify-secrets job failure = 确有部分 secret 缺（其日志仅 admin 可读；补完 secrets 重跑即知剩哪些）

## 阶段 0 · 决策（1 分钟）
- [ ] 【你】SSM 名字类型：**Trade Name「Weacond」**（RM60/年，对外打品牌推荐）vs **Personal Name**（RM30/年）。两条路步骤完全相同。

## 阶段 1 · 账号与凭据（可并行，无互相依赖）
**SSM**（步骤见会话内上一消息 / 官方 ezBiz 指南）：
- [ ] 【你】SSM4U → ezBiz 注册并验证券户（MyKad 实名）
- [ ] 【你】New Business Registration → 填表 → 信用卡/FPX 付款 → **90 天内下载证书** → 打印张贴营业场所
**Stripe**：
- [ ] 【你】dashboard.stripe.com 注册（Malaysia / sole proprietor）；**test mode 开箱即用，不等 SSM**
- [ ] 【你】Developers → API keys：复制 `pk_test_` / `sk_test_` → 填阶段 2 表 #5 / #13
- [ ] 【你】（SSM 证书到手后）live onboarding：证书 + MyKad + 本地银行账户（**个人账户即可**）→ 审核 → live keys
**Cloudflare**：
- [x] ~~Account ID / API token~~ 已在 GitHub 且生效（deploy + R2 sync 通过），勿重贴
- [x] 旧 token 已定位：部署用**最下面那把 weacondwebsite build token**（用户确认）
- [x] ~~加权限~~ 已排除：token 已含 **Workers Scripts: Edit**（用户实证）+ Pages（deploy 成功实证）→ **CF 无需任何改动**；若曾误勾额外权限框，× 关闭不保存即可
- [ ] 【你】R2 确认 `weacond-public` / `weacond-private` 双桶存在（.env.local 有 R2_PUBLIC_URL → public 桶疑似已存在）
**Supabase**：
- [ ] 【你】SQL Editor 按序跑 7 个 migration：`schema.sql → marketplace.sql → news_alerts.sql → price_alerts.sql → privacy.sql → signal_ledger.sql → support_tickets.sql`（全部 if-not-exists 可重跑；FK 扫描仅文件内依赖）
- [ ] 【你】Settings → API → **删除泄漏的 PAT**（清理遗留）
**Email**：
- [ ] 【你】CF dashboard 确认 Email Routing 开启、目的地 `weacond@gmail.com`
**已有值、只需粘贴**（.env.local / .env.vapid.local）：Alpha Vantage、Supabase URL/anon/service、VAPID 三件、R2 三件。

## 阶段 2 · GitHub Secrets（17 项 · repo → Settings → Secrets and variables → Actions）
| # | Secret | 来源 | 状态 |
|---|---|---|---|
| 1 | ALERTS_CRON_SECRET | 本批已生成写入 .env.local（openssl rand -hex 32） | 粘贴 |
| 2 | ALPHA_VANTAGE_API_KEY | .env.local | 粘贴 |
| 3 | CF_ACCOUNT_ID | 已在 GitHub | **勿重贴**（只修 token 权限） |
| 4 | CLOUDFLARE_API_TOKEN | 已在 GitHub | **勿重贴**（改权限值不变） |
| 5 | NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY | Stripe test `pk_test_` | 新造（先 test） |
| 6 | NEXT_PUBLIC_SUPABASE_ANON_KEY | .env.local | 粘贴 |
| 7 | NEXT_PUBLIC_SUPABASE_URL | .env.local | 粘贴 |
| 8 | NEXT_PUBLIC_USE_WEB_PUSH | .env.local | 粘贴 |
| 9 | NEXT_PUBLIC_VAPID_PUBLIC_KEY | .env.local | 粘贴 |
| 10 | R2_ACCOUNT_ID | .env.local | 粘贴（GitHub 在位与否未证，覆盖安全） |
| 11 | R2_API_TOKEN | .env.local | 粘贴（同上） |
| 12 | R2_PUBLIC_URL | .env.local | 粘贴 |
| 13 | STRIPE_SECRET_KEY | Stripe test `sk_test_` | 新造（先 test） |
| 14 | STRIPE_WEBHOOK_SECRET | 阶段 3 建 endpoint 后生成 | **后置** |
| 15 | SUPABASE_SERVICE_ROLE_KEY | .env.local | 粘贴 |
| 16 | VAPID_PRIVATE_KEY | .env.local | 粘贴 |
| 17 | VAPID_SUBJECT | .env.local | 粘贴 |

→ 实际要贴 = **14 项**（12 个预填值 + 2 个 Stripe key；#3/#4 已在、#14 后置）。覆盖贴安全。填完告知我，我 push + 触发 + 用 launch-check 复核 configured 从 2 往上爬。

## 阶段 3 · 部署与 Webhook
- [ ] 【我】push 两个 pending commits（清单 + gitignore）→ Deploy 自动触发；或【你】Actions → Deploy → Run workflow（等效）
- [ ] 【我】核 Actions 绿 + curl `https://weacondwebsite.pages.dev` 冒烟
- [ ] 【你】Stripe → Webhooks → Add endpoint：`https://weacondwebsite.pages.dev/api/checkout/webhook`（绑自定义域名后替换），事件含 `checkout.session.completed` + 订阅类 → 复制 `whsec_` → Secrets #14 → 再触发部署
- [ ] 【我】test mode 端到端：checkout → webhook 验签 → payment.success 权益 → 下载解锁 → 幂等 resend
- [ ] 【你】（可选）绑自定义域名：Pages → Custom domains，按提示在 CF 改 DNS

## 阶段 4 · 换 Live（依赖：SSM 证书）
- [ ] 【你】live 审核：证书 + MyKad + 银行账户 → 过审后 #5 / #13 换 live keys + 建 live webhook endpoint → 触发部署
- [ ] 【我】重跑 /tmp/audit.mjs → blockers 3→0；端到端套件再跑一轮

## 阶段 5 · 清理与遗留（多为我的活）
- [ ] 【我】R2 双桶确认存在后：取消 wrangler.toml `[[r2_buckets]]` 注释 + 删 r2-gate continue-on-error（恢复硬门禁）
- [ ] 【我】signals-free 合规文案终稿（依赖你确认免费化边界）
- [ ] 【你】Cloudflare Zero Trust → 免费 ebook 的 Public access URL（或告知期望形态，我评估替代）
- [ ] 未来批次：真正 MYR 结算 + FPX（你定 MYR 价位后我做双币种价格表）

## 已完成（无需动作）
- 仓库 + 推送链（origin `weacond/weacondwebsite` main）；deploy.yml / ci-preflight / cron workflow 在位
- VAPID 密钥对已生成；波二十七货币显示层 + 支付方式文案诚实化（3320 tests / lint / build 全绿）