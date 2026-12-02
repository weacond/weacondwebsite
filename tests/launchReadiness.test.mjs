// tests/launchReadiness.test.mjs
// 上线就绪度审计：纯函数判断「哪些核心服务已配 / 还缺」，绝不回传密钥值。
import {
  assessReadiness,
  READINESS_CHECKS,
} from "../lib/launchReadiness.js";

// 所有 blocker 类 env 变量（除法律主体外）
const BLOCKER_ENV = READINESS_CHECKS.filter((c) => c.severity === "blocker").map((c) => c.var);

function blockerEnv() {
  const env = {};
  for (const k of BLOCKER_ENV) env[k] = "configured-value-" + k;
  return env;
}

// 1) 全空 → 不可上线，blocker 缺失 = 全部 blocker 数
const r0 = assessReadiness({});
console.log("ready(empty):", r0.ready, "| blockersMissing:", r0.summary.blockersMissing);
console.assert(r0.ready === false, "empty must NOT be ready");
console.assert(r0.summary.blockersMissing === BLOCKER_ENV.length + 1, "missing should include legal blocker");
console.assert(r0.summary.total === READINESS_CHECKS.length + 1, "total = checks + 1 legal");

// 2) 所有 blocker 已配 + 法律主体已定 → 可上线（recommended/optional 可缺）
const r1 = assessReadiness(blockerEnv(), { governingLaw: "Singapore" });
console.log("ready(all blockers+law):", r1.ready, "| todo:", r1.todo.length);
console.assert(r1.ready === true, "all blockers + governingLaw => ready");
console.assert(r1.todo.length === 0, "ready => no todo");

// 3) 占位值不算已配置（.env.example 风格 "your-..."）
const r2 = assessReadiness({ ALPHA_VANTAGE_API_KEY: "your-alpha-vantage-api-key" });
console.assert(r2.checks.find((c) => c.var === "ALPHA_VANTAGE_API_KEY").configured === false, "placeholder must count as unconfigured");
console.log("placeholder treated as unconfigured: ok");

// 4) 部分配置：缺一个 blocker → 不可上线，且 todo 含该项、blocker 排在前面
const partial = blockerEnv();
delete partial.STRIPE_WEBHOOK_SECRET;
const r3 = assessReadiness(partial, { governingLaw: "Singapore" });
console.assert(r3.ready === false, "one blocker missing => not ready");
console.assert(r3.todo.length === 1 && r3.todo[0].what.includes("Webhook"), "todo should list the missing webhook (blocker first)");
console.log("partial(missing webhook) ready:", r3.ready, "| todo[0]:", r3.todo[0] && r3.todo[0].what);

// 5) 不回传密钥值：输出里不应出现任何配置的密钥字符串
const env = blockerEnv();
const r4 = assessReadiness(env, { governingLaw: "Singapore" });
const blob = JSON.stringify(r4);
console.assert(!blob.includes("configured-value-"), "must NOT leak any secret value");
console.assert(r4.note && /不回传/.test(r4.note), "note should state no secret leakage");
console.log("no secret leakage: ok");

// 6) 法律主体单独成 blocker：配齐 env 但缺 governingLaw → 不可上线
const r5 = assessReadiness(blockerEnv(), { governingLaw: "" });
console.assert(r5.ready === false, "missing governingLaw => not ready (legal is a blocker)");
const legalTodo = r5.todo.find((t) => t.what.includes("适用法律"));
console.assert(legalTodo, "todo should include the legal/jurisdiction item");
console.log("legal blocker enforced: ready=", r5.ready, "| legal in todo:", Boolean(legalTodo));

// 7) recommended（FRED）缺失不影响 ready
const r6 = assessReadiness(blockerEnv(), { governingLaw: "Singapore" });
console.assert(r6.summary.recommendedMissing >= 1, "FRED (recommended) should be counted as missing");
console.log("recommended(FRED) missing:", r6.summary.recommendedMissing, "but ready:", r6.ready);

// 8) 新增 recommended：OAuth 登录 + 站点 URL（缺失优雅降级，绝不阻塞上线）
const RECOMMENDED_ENV = READINESS_CHECKS.filter((c) => c.severity === "recommended").map((c) => c.var);
console.assert(RECOMMENDED_ENV.includes("NEXT_PUBLIC_OAUTH_PROVIDERS"), "OAuth providers should be a recommended check");
console.assert(RECOMMENDED_ENV.includes("NEXT_PUBLIC_SITE_URL"), "SITE_URL should be a recommended check");
console.assert(!BLOCKER_ENV.includes("NEXT_PUBLIC_OAUTH_PROVIDERS"), "OAuth must NOT be a blocker (graceful degrade to email login)");
console.assert(!BLOCKER_ENV.includes("NEXT_PUBLIC_SITE_URL"), "SITE_URL must NOT be a blocker");
console.log("OAuth + SITE_URL are recommended (non-blocking): ok");

// 9) 新增 recommended：Cookie 横幅 + 专业联系邮箱（缺失优雅降级，绝不阻塞上线）
const RECOMMENDED_ENV2 = READINESS_CHECKS.filter((c) => c.severity === "recommended").map((c) => c.var);
console.assert(RECOMMENDED_ENV2.includes("NEXT_PUBLIC_COOKIE_BANNER_ENABLED"), "cookie banner should be recommended");
console.assert(RECOMMENDED_ENV2.includes("NEXT_PUBLIC_CONTACT_EMAIL"), "contact email should be recommended");
console.assert(!BLOCKER_ENV.includes("NEXT_PUBLIC_COOKIE_BANNER_ENABLED"), "cookie banner must NOT be a blocker");
console.assert(!BLOCKER_ENV.includes("NEXT_PUBLIC_CONTACT_EMAIL"), "contact email must NOT be a blocker");
// §0u 分析管道：ANALYTICS_SINK_URL 为 optional（非阻塞）——缺则仅写日志，不阻塞上线
const OPTIONAL_ENV = READINESS_CHECKS.filter((c) => c.severity === "optional").map((c) => c.var);
console.assert(OPTIONAL_ENV.includes("ANALYTICS_SINK_URL"), "ANALYTICS_SINK_URL should be an optional check");
console.assert(!BLOCKER_ENV.includes("ANALYTICS_SINK_URL"), "ANALYTICS_SINK_URL must NOT be a blocker");
// 联系邮箱：gmail 非专业（recommended-missing），域名邮箱专业（configured）——验证 check 谓词生效
const rGmail = assessReadiness(blockerEnv(), { governingLaw: "Singapore", contactEmail: "weacond@gmail.com" });
const gmailItem = rGmail.checks.find((c) => c.var === "NEXT_PUBLIC_CONTACT_EMAIL");
console.assert(gmailItem && gmailItem.configured === false, "gmail counts as unconfigured (not professional)");
const rDomain = assessReadiness(blockerEnv(), { governingLaw: "Singapore", contactEmail: "privacy@weacond.com" });
const domainItem = rDomain.checks.find((c) => c.var === "NEXT_PUBLIC_CONTACT_EMAIL");
console.assert(domainItem && domainItem.configured === true, "domain email counts as configured (professional)");
// 加 check 谓词不破坏 ready 逻辑：recommended 缺失绝不阻塞上线
console.assert(rGmail.ready === true, "gmail (recommended) missing does NOT block launch");
console.log("cookie banner + professional email are recommended (non-blocking): ok");

console.log("ALL PASS");
