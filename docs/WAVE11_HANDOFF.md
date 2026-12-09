# 波十一交接文档（WCAG-AA 设计系统 + 合规文案审计）— 2026-12-09

> 用途：波十一两条主线完结交接——① 设计系统（语义色令牌 + `wc-*` 组件类，WCAG AA 对比度
> 作为合规约束而非审美）；② 合规文案审计（承诺型营销话术全站清零 + 守卫锁死防回归）。
> 约定沿用 DEV_HANDOVER.md §2 五条核心约定（纯函数核心 + 单一事实源 + fail-closed +
> 诚实降级 + 改源必同步回归测试），本波全部继承——contrast.js 纯函数+纯数据、PALETTES
> 为色板唯一事实源、tailwind.config 解析失败即抛错（fail-closed）、双守卫进 CI。

## 基线（全部实测验证，非声称）
- node 测试 **3135/3135**（波十基线 3129 → +6：`tests/designCompliance.guard.test.mjs` 4 用例
  + `tests/complianceCopy.guard.test.mjs` 2 用例）
- lint 0（`npm run lint` = `next lint --max-warnings 0`，EXIT 0 "No ESLint warnings or errors"）
- `next build` EXIT 0；本波触碰的 7 页全部静态预渲染：/ 19 kB · /pricing 7.47 kB ·
  /signals 9.19 kB · /developers 8.12 kB · /paper 8.29 kB · /backtest 26.2 kB · /resources 4.98 kB
  （build log 路由表实测）
- build 期 27 次 `R2 index error: fetch failed` = 既有诚实降级（桶未建 → 本地 index.json 兜底），
  与波十相同，非本波回归
- 守卫负向验证（有牙实证）：向 resources.js 注入 `零风险模拟盘` 行 → complianceCopy 守卫变红 →
  移除注入还原 → 守卫复绿

## 新增文件（3）
| 文件 | 作用 |
|---|---|
| `lib/contrast.js` | WCAG 对比度纯函数 + 设计令牌色对注册表：`hexToRgb`/`relativeLuminance`/`contrastRatio`/`meetsAA`；`SURFACES`（浅/深 4 面色）；`DESIGN_TOKEN_PAIRS` **27 对**（浅 16 + 深 11，每对自带 min 档）；`PALETTES`（brand/signal/slate 色阶，**唯一事实源**）；`SIGNAL_MAP`。无 DOM/React/Tailwind 依赖，node:test 直接驱动 |
| `tests/designCompliance.guard.test.mjs` | 4 用例：① 27 色对逐对实算 AA ② 纯函数自检（已知值抽查）③ tailwind.config.js 色板与 contrast.js PALETTES **三方一致同源** ④ globals.css 带齐 wc-* 组件类（按钮/卡片/徽章/焦点环/禁用/四态） |
| `tests/complianceCopy.guard.test.mjs` | 2 用例：① 全站承诺话术扫描（pages/components/lib/contexts；RULES 表 + 每规则 okIf 行级豁免 + 否定/疑问豁免 + 注释行跳过）② 豁免规则自检（每条 okIf 两侧边界锁死：合法术语必过、承诺话术必拦、注释豁免生效） |

## 同步修改（13 文件）
### 设计系统（2）
- `styles/globals.css`（+124 行）：wc-* 组件类——`wc-btn`（+primary/secondary、:hover/:active
  加深、:disabled/[aria-disabled] 规范灰含 dark 变体）、`wc-card`、`wc-badge`（live/partial/demo/
  danger 四态，对齐 /api/signals dataMode）、`wc-focus`（focus-visible 环）
- `tailwind.config.js`（+26 行）：brand/signal/slate 语义色阶进 Tailwind 主题——构建期读
  lib/contrast.js 源码求值 PALETTES 字面量（CJS/ESM 桥，解析失败抛错 = fail-closed），
  不手抄色值；designCompliance 守卫③断言三方一致

### 合规文案审计（6 文件 10 处）
- `lib/emptyState.js`：模拟盘空态标题 无风险练习场→虚拟资金练习场 / risk-free sandbox → virtual-funds sandbox
- `lib/firstRun.js`：新手引导 零风险试一次→用虚拟资金试一次 / Try it risk-free → Practice with virtual funds
- `lib/toolsIndex.js`：移动止损描述「1R保本，锁定R」→「锁定≥1R收益」（机制描述照实说）
- `pages/backtest.js`：validate the strategy risk-free → with virtual funds
- `pages/paper.js`：副标题 零风险练习→虚拟资金练习 / Practice with zero risk → Practice with virtual funds
- `pages/resources.js`：零风险模拟盘→虚拟资金模拟盘 / Risk-free full-cycle simulation → Full-cycle simulation with virtual funds

### wc-* 应用（5 文件 13 处编辑）
- `pages/index.js`（5）：工具区主 CTA → `wc-btn-primary`；搜索 CTA → `wc-btn-secondary`；
  定价预览 CTA → `wc-btn-primary`；工具卡 → `wc-card`；hero signals 按钮 hover:bg-indigo-500 →
  indigo-700（AA hover 修复）
- `pages/signals.js`（2）：dataMode 三态 + techLoading 徽章 → `wc-badge-live/partial/demo`
  （同一 JSX 块 4 处徽章实例）；升级 CTA → `wc-btn-primary`
- `pages/pricing.js`（2）：非高亮方案卡 → `wc-card`；支付方式卡 → `wc-card`（高亮卡保留
  indigo-600 实底——配白字 6.29:1 已达标）
- `components/PlanCta.js`（3）：free/contact 链接 + 付费订阅按钮（highlight/非 highlight 两分支）
  → `wc-btn-primary/secondary`；顺带修复 hover:bg-indigo-500 配白字 4.47:1（AA 边缘不达标）
- `pages/developers.js`（1）：控制台 Run 按钮 → `wc-btn-primary`（禁用态从 opacity-50 换成
  wc-btn:disabled 规范灰，含 dark 变体）

## 合规边界（本波做成设计，非事后补丁）
- **承诺话术清零**：零风险/risk-free/保证收益/稳赚类营销话术全站禁绝；模拟盘的事实 =
  「不碰真金白银、虚拟资金」，照实说即可（证券投顾合规 + 广告法）
- **合法金融术语精确豁免**：每规则 okIf 行级豁免——保本止损/break-even（止损策略名）、
  无风险利率/risk-free rate/rf 标签（金融概念）、「归零风险」（风险描述，负向断言排除）；
  豁免绑定同行具体语境，不许整文件放行
- **诚实 FAQ 不是承诺**：否定/疑问语境（「信号能保证盈利吗？→ 不能」）豁免，但豁免逻辑
  本身被自检用例锁死
- **WCAG AA 对比度是合规约束**：27 色对注册逐对实算；浅底文本一律 700 档、深底一律
  300/400 档、实底徽章白字配 700 档；**hover/active 态同在审计范围**（本波修复 2 处手抄
  bg-indigo-600 hover:bg-indigo-500：静息 6.29:1 达标、hover 4.47:1 不达标）

## 诚实边界（有意为之，非缺陷）
- **hero 深色大按钮保留自定义样式**（index.js）：wc-* 是浅色面组件类；hero 是深色品牌展示面
  （py-4/rounded-xl 大尺寸），强套 wc-btn 会缩小 CTA 层级；本波只修其 hover 色至 AA 达标
- **developers 控制台文字型按钮**（Open Console/Copy 下划线）保留 text-link 惯例，不升 wc-btn
- **PlanCta 月/年切换**（segmented control）非 CTA，保留；**StaleBadge**（signals 数据陈旧度
  徽章）为共享组件，本波未动
- **无新增路由** → sitemap 不变；PLAN.md 未改（本波横切、无对应路线图表行；§7 是产品阶段
  路线图而非波次追踪器，波次记录惯例 = 本文档）
- **e2e（playwright）未重跑**：本波页面改动全部为 className 级（零行为变化），node 守卫
  3135 用例覆盖结构/行为契约；浏览器级回归属上线前动作

## 本波教训（新增）
- **合规白名单设计演进**：全局关键词/文件级豁免 → 每规则 okIf 行级豁免 + 自检用例。教训：
  一刀切豁免会放过「合法语境里出现的承诺话术」、误伤「承诺语境里的合法术语」——豁免必须
  绑定同行具体语境，且豁免逻辑自身要守卫锁死
- **对比度审计必须覆盖 hover/active 态**：全站手抄 `bg-indigo-600 hover:bg-indigo-500` 模式
  静息态 6.29:1 达标、hover 态 4.47:1 不达标——WCAG 1.4.3 适用于所有状态，不只静息态
- **守卫注释也会漂移**：complianceCopy 头注释在加了 COMMENT_LINE 机制后仍写「含注释会误报」
  ——注释也是文档，机制变了必须同步（本波已修正为「6 文件 10 处」+ 现行豁免机制描述）
- **CJS 不能 require ESM**：tailwind.config.js 构建期读 contrast.js 源码求值纯数据字面量 +
  守卫断言同源，避免色板第二份手抄
- 工具链坑：旧版 esbuild 不支持 `--jsx=automatic`（语法检查用 stdin + `--loader=jsx`）；
  git 命令必须 `--no-pager`（本会话曾因此挂起 300 秒）

## 上线动作（你侧）
1. 本波纯前端类 + 文案 + 守卫，**无配置/上线动作**；部署后抽查 /pricing 方案卡与 CTA、
   /signals dataMode 徽章渲染
2. 后续改色阶只改 lib/contrast.js PALETTES（tailwind 同源 + 守卫锁死）；新页 CTA/卡片/徽章
   直接用 wc-* 类（designCompliance 守卫④锁类齐全性）
3. 新营销文案须过 complianceCopy 守卫：承诺话术 CI 直接拦截；合法金融术语被误伤时，给对应
   规则加 okIf 豁免并同步补自检边界用例