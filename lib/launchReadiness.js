// lib/launchReadiness.js — 上线就绪度审计（纯函数，SSR/Edge 安全，无浏览器 API、无网络）
// 用途：把「我还要去配什么」变成一次可机读的判断。
//   - 只判断「配置是否存在」，**绝不回传密钥值本身**（安全）。
//   - 占位值（如 .env.example 里的 "your-..."）一律视为「未配置」。
//   - 严重度：blocker = 缺失则对应核心功能不可用；recommended = 缺失则降级；optional = 锦上添花。
// 真实 env 变量名以 .env.example 与代码内 process.env 引用为准。

// 把任意 env 对象里某个键当作「已配置」的判定：非空、非纯占位/测试值。
function isSet(env, name) {
  const v = env ? env[name] : undefined;
  if (typeof v !== "string") return false;
  const t = v.trim();
  if (!t) return false;
  // 占位 / 示例 / 测试值一律视为「未配置」
  if (t.startsWith("your-") || t.startsWith("sk_test_") || t.startsWith("pk_test_")) return false;
  if (t === "false" || t.toLowerCase() === "null" || t.toLowerCase() === "undefined") return false;
  return true;
}

// 免费邮箱服务商：域名邮箱才算「专业」，提升法律主体可信度（gmail/hotmail 等显业余）。
const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "outlook.com", "live.com",
  "yahoo.com", "aol.com", "icloud.com", "me.com", "qq.com", "163.com", "126.com",
  "sina.com", "foxmail.com", "proton.me", "protonmail.com", "gmx.com",
  "mail.com", "yandex.com", "nmail.com",
]);
// 专业联系邮箱 = 形如 a@b.c（前缀非空 + 仅一个 @ + 真实域名）且域名非免费服务商。
export function isProfessionalEmail(email) {
  const t = typeof email === "string" ? email.trim().toLowerCase() : "";
  const at = t.indexOf("@");
  if (at < 1 || t.indexOf("@", at + 1) !== -1) return false; // 前缀非空 + 仅一个 @
  const domain = t.slice(at + 1);
  if (domain.length < 3 || domain.lastIndexOf(".") < 1) return false; // 需真实域名（含点）
  return !FREE_EMAIL_DOMAINS.has(domain);
}

// 检查清单。每项：var(env 变量名), label(双语简短), where(在哪配), hint, severity。
// severity: "blocker" | "recommended" | "optional"
export const READINESS_CHECKS = [
  {
    var: "ALPHA_VANTAGE_API_KEY",
    label: "实时行情 / 价格告警取价（缺则告警基于演示数据触发）",
    where: "GitHub Secrets → Actions（CI 白名单已补，自动写进 Cloudflare 运行时）",
    hint: "免费 5 次/分：alphavantage.org/support/#api-key",
    severity: "blocker",
  },
  {
    var: "FREDSERIESKEY",
    label: "FRED 宏观指标（利率/通胀/就业，缺失则宏观为演示）",
    where: "GitHub Secrets",
    hint: "fred.stlouisfed.org 注册免费 key",
    severity: "recommended",
  },
  {
    var: "STRIPE_SECRET_KEY",
    label: "支付：Stripe 服务端密钥",
    where: "GitHub Secrets + Stripe 后台",
    hint: "sk_live_...（上线用 live，非 test）",
    severity: "blocker",
  },
  {
    var: "STRIPE_WEBHOOK_SECRET",
    label: "支付：Stripe Webhook 签名密钥",
    where: "Stripe 后台 → Webhooks → 复制 whsec_...",
    hint: "无它则订阅状态无法回传，用户付了却拿不到权益",
    severity: "blocker",
  },
  {
    var: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
    label: "支付：Stripe 前端发布密钥",
    where: "GitHub Secrets",
    hint: "pk_live_...",
    severity: "blocker",
  },
  {
    var: "NEXT_PUBLIC_SUPABASE_URL",
    label: "用户/订阅/任务：Supabase 项目地址",
    where: "Supabase 项目 → Settings → API",
    hint: "跑过 supabase/schema.sql 再填",
    severity: "blocker",
  },
  {
    var: "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    label: "用户/订阅：Supabase anon 密钥（前端）",
    where: "Supabase 项目 → Settings → API",
    severity: "blocker",
  },
  {
    var: "SUPABASE_SERVICE_ROLE_KEY",
    label: "用户/订阅：Supabase service_role 密钥（服务端）",
    where: "Supabase 项目 → Settings → API（勿泄露到前端）",
    severity: "blocker",
  },
  {
    var: "NEXT_PUBLIC_SITE_URL",
    label: "站点根 URL（OAuth 回调 /auth/callback 与规范链接/canonical 依赖它）",
    where: ".env.local + GitHub Secrets",
    hint: "填生产域名如 https://weacond.com；OAuth 跳转 URI 由它推导（见 docs/plans/OAUTH_GOOGLE.md）",
    severity: "recommended",
  },
  {
    var: "NEXT_PUBLIC_OAUTH_PROVIDERS",
    label: "第三方登录（Google 等；不配则登录页只显示邮箱登录，优雅降级）",
    where: "lib/oauth.js（单一事实源）+ Supabase Dashboard → Authentication → Providers",
    hint: "先在 Supabase 配好 provider 凭证，再设本变量=google（逗号分隔；其余自动过滤）",
    severity: "recommended",
  },
  {
    var: "NEXT_PUBLIC_COOKIE_BANNER_ENABLED",
    label: "Cookie 同意横幅（GDPR/CCPA：向用户告知并征得同意；不配则不展示，仅会话必需）",
    where: ".env.local + GitHub Secrets",
    hint: "面向欧盟/加州用户建议启用（=true）；不配优雅降级为不展示横幅",
    severity: "recommended",
  },
  {
    var: "NEXT_PUBLIC_CONTACT_EMAIL",
    label: "联系邮箱应为域名邮箱（非 gmail/hotmail 等免费邮箱，提升法律主体可信度）",
    where: ".env.local 设 NEXT_PUBLIC_CONTACT_EMAIL（例 privacy@weacond.com）",
    hint: "当前默认 weacond@gmail.com 为占位；改域名邮箱后此项自动通过",
    severity: "recommended",
    check: (env, options) =>
      isProfessionalEmail((options && options.contactEmail) || (env && env.NEXT_PUBLIC_CONTACT_EMAIL)),
  },
  {
    var: "R2_API_TOKEN",
    label: "电子书下载：Cloudflare R2 访问令牌",
    where: "Cloudflare R2 → API Tokens",
    hint: "先 npm run enable:r2 创建 weacond-public / weacond-private 双桶",
    severity: "blocker",
  },
  {
    var: "R2_PUBLIC_URL",
    label: "电子书下载：R2 公开桶 URL",
    where: "Cloudflare R2 → weacond-public",
    severity: "blocker",
  },
  {
    var: "OPENAI_API_KEY",
    label: "云端 AI 推理（可选；本地 AI 不需要它）",
    where: "GitHub Secrets",
    hint: "没有也能跑本地 AI（WebGPU）；有它则云端补盲",
    severity: "optional",
  },
  {
    var: "ERROR_SINK_URL",
    label: "错误上报（可选）",
    where: "GitHub Secrets",
    hint: "接 Sentry/自建 sink 才有意义",
    severity: "optional",
  },
  {
    var: "ANALYTICS_SINK_URL",
    label: "漏斗事件转发（可选；缺则 §0u /api/events 仅写 Cloudflare Logs 台账，仍可机读）",
    where: "GitHub Secrets",
    hint: "接 Plausible/自建分析平台才有可视化仪表盘；不配也能跑（事件落日志、漏斗可统计）",
    severity: "optional",
  },
  // ── Web Push / 价格告警（缺则推送静默失效；VAPID 三项为 blocker，其余 recommended 优雅降级）──
  {
    var: "VAPID_PRIVATE_KEY",
    label: "Web Push 推送：VAPID 服务端私钥（缺则告警无法送达）",
    where: "Cloudflare 控制台 Variables / 或 GitHub Actions secret + CI 白名单（已补）",
    hint: "node scripts/generate-vapid-keys.mjs 生成；建议填输出的 JWK 形式（VAPID_PRIVATE_KEY_JWK），勿用 \\n 转义 PEM",
    severity: "blocker",
  },
  {
    var: "VAPID_SUBJECT",
    label: "Web Push 推送：VAPID subject（须 mailto: 或 https://，与私钥成对）",
    where: "Cloudflare 控制台 Variables / GitHub Actions secret",
    hint: "例 mailto:alerts@weacond.com；缺它私钥无效",
    severity: "blocker",
  },
  {
    var: "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
    label: "Web Push 推送：VAPID 公钥（前端 subscribe 用，构建期烘焙进客户端 bundle）",
    where: "GitHub Actions secret + deploy.yml 构建 env（已补）",
    hint: "缺它浏览器拿不到公钥 → subscribeToPush('') 抛错、订阅建不出来；须与私钥同对",
    severity: "blocker",
  },
  {
    var: "ALERTS_CRON_SECRET",
    label: "价格告警触发守卫密钥（缺则 /api/cron/alerts 处于开放）",
    where: "Cloudflare 控制台 Variables / GitHub Actions secret",
    hint: "配后 Cloudflare Cron 不能用 header 鉴权，须用 ?token=<secret> 或 ?x-cron-secret=<secret>",
    severity: "recommended",
  },
  {
    var: "NEXT_PUBLIC_USE_WEB_PUSH",
    label: "Web Push 全站注册开关（=true 时 _app.js 全站注册 /sw.js）",
    where: "GitHub Actions secret + deploy.yml 构建 env（已补）",
    hint: "建议 =true；watchlist 订阅按钮本身不依赖它，但全站通知注册/点击靠它",
    severity: "recommended",
  },
];

// 适用法律：来自 lib/legalContent.js 的 PLATFORM_JURISDICTION（构建期常量）。
// 这里用注入的 governingLaw 字段判断，避免在 API 运行时 import 页面常量。
export function assessReadiness(env, options = {}) {
  const governingLaw = (options.governingLaw || "").trim();
  const results = READINESS_CHECKS.map((c) => ({
    ...c,
    // 默认按 env 存在性判定；含 check 字段的项用其自定义判定（如「联系邮箱是否专业」）。
    configured: c.check ? c.check(env, options) : isSet(env, c.var),
  }));
  // 法律主体（单独一项，blocker：上线前必须确定管辖法）
  const legal = {
    var: "PLATFORM_JURISDICTION.governingLaw",
    label: "适用法律/注册主体（决定争议解决与牌照边界）",
    where: "编辑 lib/legalContent.js 的 PLATFORM_JURISDICTION",
    hint: "建议新加坡/美国/马来西亚；决定后代码自动在 /terms 渲染真实管辖",
    severity: "blocker",
    configured: Boolean(governingLaw),
  };
  const all = [...results, legal];

  const blockersMissing = all.filter((c) => c.severity === "blocker" && !c.configured);
  const recommendedMissing = all.filter((c) => c.severity === "recommended" && !c.configured);
  const optionalMissing = all.filter((c) => c.severity === "optional" && !c.configured);

  return {
    // 可上线 ⇔ 没有任何 blocker 缺失（recommended/optional 不影响上线）
    ready: blockersMissing.length === 0,
    summary: {
      total: all.length,
      configured: all.filter((c) => c.configured).length,
      missing: all.filter((c) => !c.configured).length,
      blockersMissing: blockersMissing.length,
      recommendedMissing: recommendedMissing.length,
      optionalMissing: optionalMissing.length,
    },
    // 上线前必做（blocker，按定义顺序）；ready ⇔ todo.length === 0
    todo: blockersMissing.map((c) => ({
      what: c.label,
      where: c.where,
      hint: c.hint,
      severity: c.severity,
    })),
    // 建议做（recommended）+ 可选（optional），不影响上线判断
    recommended: recommendedMissing.map((c) => ({
      what: c.label,
      where: c.where,
      hint: c.hint,
      severity: c.severity,
    })),
    optional: optionalMissing.map((c) => ({
      what: c.label,
      where: c.where,
      hint: c.hint,
      severity: c.severity,
    })),
    checks: all,
    note: "本端点只判断配置是否存在，不回传任何密钥值。",
  };
}

export default assessReadiness;
