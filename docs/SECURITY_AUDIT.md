# Weacond 安全审计分诊（npm audit）

> 2026-12-08 三波硬化产出。方法：`npm audit --json` 全量分级（44 条 → 生产面/dev 面分治）。
> 结论固化于此防过期；审计数字随上游公告变动，**生产面清零 + 适用性分析**才是发布门禁（见下）。

## 生产面（`npm audit --omit=dev`）

| 包 | 处置 | 状态 |
|---|---|---|
| postcss（next 内嵌钉死 8.4.31） | `overrides.postcss: ^8.5.23`（devDep 同步升）强制 8.5.34 | ✅ 已修（CVE 修复版 ≥8.5.23） |
| next（聚合 26 公告，critical） | 适用性分析 + 缓解 + 迁移路径（下） | ⚠️ 14.x 线无补丁版 |

### next critical 适用性分析（逐公告面）

- **CVE-2025-59471**（Image Optimizer remotePatterns DoS）：成立条件 = 攻击者能在**允许的域名**上提供超大图。
  本站 remotePatterns 仅 `weacond.com` 自有域名、无用户上传面 → **适用性极低**。
  缓解（运营）：CF WAF 对 `/_next/image` 加速率限制。补丁版 15.5.10 / 16.1.5。
- **RSC 反序列化 DoS**：本站 Pages Router、无 React Server Components → **不适用**。
- 其余公告面多为 App Router / middleware / canary 特性 → 逐条清单以 `npm audit --json` 现场为准（不固化防过期）。

### 修复路径（运营决策，独立任务）

next-on-pages **v1 peer 上限 15.5.2** < 补丁版 15.5.10 → v1 适配器内**不可达**。
选项：① Cloudflare 官方 OpenNext 适配器（`@opennextjs/cloudflare`）迁移（Next 15/16）；② 等 next-on-pages 放宽 peer。
两者均为大改，需运营点头后单独立项。

## dev 面（42 条，全部 dev-time 或上游 NO-FIX）

| 组 | 代表 | 理由 |
|---|---|---|
| wrangler/miniflare 链 | wrangler、miniflare、undici、ws、@esbuild-plugins/* | 上游 NO-FIX；仅 CI/本地运行时 |
| vercel 工具链 | @vercel/*、vercel | break-change 聚合；构建期工具，不进 Pages 运行时 |
| eslint 链 | glob、minimatch、ajv、rimraf、flat-cache | dev-time ReDoS/注入面；CI 为 Linux/macOS |
| 原生/二进制 | sharp（libvips NO-FIX）、tar、cross-spawn | cross-spawn 注入仅 Windows；sharp 不进 Pages 运行时 |
| 校验 | zod <4.6.6 | 上游 NO-FIX；transitive |

CI `audit` job 设计即 `continue-on-error`（deploy.yml）：上游公告节奏不由仓库控制，硬门禁会因上游事件假红。
**复诊节奏**：每次依赖升级波 / Next 大版本迁移时重跑 `npm audit --omit=dev` 并更新本文；生产面新增可修项当波修。