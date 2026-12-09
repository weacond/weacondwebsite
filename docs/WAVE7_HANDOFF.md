# 波七交接文档（i18n EN 运行时 CJK 泄漏审计）— 2026-12-09 第二批交接

> **✅ 2026-12-09 第三批已完结（本归档仅作过程备忘，新工作请读 DEV_HANDOVER.md）**
> 下表「剩余 7 路由」已全部修复：i18nEn **145/145**、全量 e2e **427/427 ×2**、
> `e2e/i18nEn.spec.mjs` 已入库（commit `70fef18`，18 files +496/−145）。
> 修法落地：/backtest（PRESET labelEn + dsr/pwf lang 透传 + 渲染期取 *En）、
> /csp-wheel（cspYield/wheelAsymmetry/rollTiming lang 尾参）、/launchcheck
> （READINESS_CHECKS 22 项+legal 增 labelEn/whereEn/hintEn，assessReadiness 透传）、
> /mcp（tools.js 12 工具 titleEn/descriptionEn + listToolDefs 条件透传）、
> /signals（SIGNALS 移入 useMemo([lang, techResults])，computeSignalScore 传 lang）、
> /signals/[ticker]（rationaleEn/disclaimerEn 渲染）、/support-resistance（lang 尾参）。
> **新教训**：/macro 泄漏是 mount fetch 陈旧闭包把 zh 烘焙进 state——单跑 e2e 假绿
> （300ms 快照早于 fetch 完成），全量并发才捕获。修法是 note state 只存原始事实、
> 文案渲染期按 lang 计算；**验证 i18n 修复必须跑全量套件，勿信单跑绿**。
> 环境备忘（仍有效）：提交严禁 heredoc（会卡终端），消息写 /tmp/msg.txt → `git commit -F`；
> 2026-12-09 起 git 身份已配置（Kendrick + GitHub noreply），新提交作者不再是主机名邮箱。

> 用途：供**新会话**无缝续接波七剩余工作。上一会话因 oMLX 上下文墙中断（已调 96K，10 模型全部 98304 验证过）。

## 当前基线（全部验证过，已提交）
- build EXIT 0 · lint 0（no-undef=error 门禁在场）· node 测试 3050/3050 · i18nEn 138/145
- **`e2e/i18nEn.spec.mjs` 故意未提交（untracked）**：还剩 7 路由泄漏，提交会红 CI。修完再 `git add` 它。
- `e2e/routeInventory.mjs` 已提交（a11y.spec 依赖它）。

## 已完成（两批累计）
1. 审计规格 `e2e/i18nEn.spec.mjs`：143 路由 EN 模式零 CJK；TreeWalker 跳过
   `[data-lang-switcher]`/aria-hidden/hidden/不可见；fixture 自证；ALLOW 清单（现仅 /zh）。
2. `/ai` useRouter 回归修复 + no-undef 门禁 + lintConfig 契约④。
3. 徽章冻结 bug（/ai /copilot）：effect 早退把 recBadge 冻结在旧语言 → setRecBadge 提到早退前。
4. 已修路由（EN 下已零泄漏）：/ai /copilot /macro /putseller /digest /r-multiple
   （+前批 hedge/leverage/system/voltarget/xirr/compare/options/regime/correlation 等 lib 层）。
5. 模式备忘：lib 数据对象加 `xxxEn` 字段 + 页面 `lang === "en" ? (x.xEn || x.x) : x.x`；
   lib 函数加 `lang = "zh"` 尾参 + 调用点传 lang + useMemo deps 补 lang。

## 剩余 7 路由（重扫命令：`npx playwright test e2e/i18nEn.spec.mjs`，映射脚本 /tmp/weacond-i18n-map.mjs 改 log 路径）
| 路由 | 命中数 | 性质与修法 |
|---|---|---|
| /backtest | 18 | ①PRESET_MARKETS 消费端用 labelEn（lib 已有字段，pages/backtest.js option 渲染处选 lang）②「自定义参数」option ③双均线交叉策略名（lib/backtest 策略字典加 nameEn）④方法论 li×9 + 免责声明：找 pages/backtest.js 方法论区块，仿其他页 methodology 双语模式（查 REPRO/spec 区块现有 lang 三元惯例）|
| /csp-wheel | 15 | lib/cspWheel.js：方法论 li×9 + insight div×2（「call 侧权利金严重不足…」「外在价值尚足…」）→ lib 函数加 lang 尾参（照 hedgeInsight 模式）+ 页面传 lang |
| /launchcheck | 32 | 整页部署清单 zh-only（div×32）。工作量大：整页字典化（页面已有 zh/en 容器则扩，无则建）。**或**与用户确认此页是否 owner-only 内部工具页 → 若是可考虑 ALLOW+noindex（需用户决策，别擅自豁免）|
| /mcp | 26 | 工具目录 span×13 + p×13（Kelly/ATR/破产概率/风险预算…描述）。查 pages/mcp.js 工具数据源（lib/toolsIndex.js?）加 descEn/descriptionEn + 渲染选 lang |
| /signals | 4 | rationale 中文泄漏：页面客户端重算信号时 lib/signals.js 的 computeSignal 调用没传 lang（lib 已支持 rationale 双语）→ 找 pages/signals.js 调用点传 lang |
| /signals/NVDA | 4 | ①rationale 同上（服务端 /api/signals 构建，需 API 支持 lang 参数或页面端翻译）②**JSON.stringify(rationale) 直接渲染进 <p>**（pages/signals/[ticker].js:32-33,108）——两语言都是坏渲染，改字段级列表渲染 |
| /support-resistance | 7 | 方法论 li×5+：lib 或页面的方法论数组加 En 对（照 backtest 惯例）|

修完标准：i18nEn 145/145 → `git add e2e/i18nEn.spec.mjs` → 全量验证 → 提交。

## 环境与流程备忘
- e2e webServer 复用旧端口进程：改码后必须 `pkill -f 'next start'` + `npm run build` 再跑。
- 提交严禁 heredoc（卡终端+留 index.lock）：消息写 /tmp/msg.txt → `git commit -q -F`。
- oMLX：96K 窗口（98304）；Cline 客户端若仍报 65536 → 模型设置里重选模型触发重探测。
- 选择性提交手法：`git add -A && git reset -q -- e2e/i18nEn.spec.mjs && git commit -q -F /tmp/msg.txt`。