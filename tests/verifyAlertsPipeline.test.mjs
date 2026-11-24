// tests/verifyAlertsPipeline.test.mjs — 价格告警管线「线上探针」的纯判定单测（不触网、不读密钥）。
// 覆盖 healthUrl / withToken / resolveProbeUrl / verdictFromHealth / exitCodeFor 五个纯函数。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  healthUrl,
  withToken,
  resolveProbeUrl,
  verdictFromHealth,
  exitCodeFor,
} from "../scripts/verifyAlertsPipeline.mjs";

// ---- healthUrl：取 origin + 拼 health path，忽略 base 的 query/hash ----
test("healthUrl 拼出 origin + 默认 health 路径", () => {
  assert.equal(healthUrl("https://weacondwebsite.pages.dev"), "https://weacondwebsite.pages.dev/api/cron/alerts/health");
});
test("healthUrl 忽略 base 上的 query/hash，只保留 origin", () => {
  assert.equal(
    healthUrl("https://weacondwebsite.pages.dev/foo?x=1#h"),
    "https://weacondwebsite.pages.dev/api/cron/alerts/health"
  );
});
test("healthUrl 保留端口", () => {
  assert.equal(
    healthUrl("http://localhost:3000"),
    "http://localhost:3000/api/cron/alerts/health"
  );
});
test("healthUrl 可覆盖路径", () => {
  assert.equal(
    healthUrl("https://x.dev", "/api/cron/alerts/health?dry=1"),
    "https://x.dev/api/cron/alerts/health?dry=1"
  );
});
test("healthUrl 空 / 非字符串 / 非法 URL 抛错", () => {
  assert.throws(() => healthUrl(""));
  assert.throws(() => healthUrl(null));
  assert.throws(() => healthUrl("not a url"));
});

// ---- withToken：有 token 才追加 ?token=（CF Cron 唯一通道），无则原样返回；绝不回显值 ----
test("withToken 有 token → 追加 ?token=", () => {
  assert.equal(withToken("https://x.dev/api/cron/alerts/health", "s3cr3t"), "https://x.dev/api/cron/alerts/health?token=s3cr3t");
});
test("withToken 无 token（空串/null/undefined）→ 原样返回", () => {
  const u = "https://x.dev/api/cron/alerts/health";
  assert.equal(withToken(u, ""), u);
  assert.equal(withToken(u, null), u);
  assert.equal(withToken(u, undefined), u);
});
test("withToken 已有 query 时用 & 拼接并保留原参数", () => {
  assert.equal(withToken("https://x.dev/api/cron/alerts/health?dry=1", "k"), "https://x.dev/api/cron/alerts/health?dry=1&token=k");
});

// ---- resolveProbeUrl：--url > 位置 URL > env 回退 > null ----
test("resolveProbeUrl 优先 --url 标志", () => {
  assert.equal(
    resolveProbeUrl({ argv: ["--url", "https://a.dev"], env: { PAGES_URL: "https://b.dev" } }),
    "https://a.dev"
  );
});
test("resolveProbeUrl 取位置 URL（无 --url 时）", () => {
  assert.equal(resolveProbeUrl({ argv: ["https://c.dev"], env: {} }), "https://c.dev");
});
test("resolveProbeUrl env 按序回退 PAGES_URL > CF_PAGES_URL > DEPLOY_URL", () => {
  assert.equal(
    resolveProbeUrl({ argv: [], env: { PAGES_URL: "https://p.dev", CF_PAGES_URL: "https://cf.dev" } }),
    "https://p.dev"
  );
  assert.equal(
    resolveProbeUrl({ argv: [], env: { CF_PAGES_URL: "https://cf.dev", DEPLOY_URL: "https://d.dev" } }),
    "https://cf.dev"
  );
  assert.equal(resolveProbeUrl({ argv: [], env: { DEPLOY_URL: "https://d.dev" } }), "https://d.dev");
});
test("resolveProbeUrl 三者皆无 → null", () => {
  assert.equal(resolveProbeUrl({ argv: ["--dry"], env: {} }), null);
});

// ---- verdictFromHealth：按 health 端点真实 schema（ok/counts/missing/warnings）归约 ----
test("verdictFromHealth live = 配齐(ok:true) 且有在册(counts>0)", () => {
  const v = verdictFromHealth({ ok: true, missing: [], counts: { alerts: 3, subscriptions: 7 } });
  assert.equal(v.level, "live");
  assert.equal(v.ok, true);
});
test("verdictFromHealth inert = 配齐(ok:true) 但无在册(counts 全 0)", () => {
  const v = verdictFromHealth({ ok: true, missing: [], counts: { alerts: 0, subscriptions: 0 } });
  assert.equal(v.level, "inert-preview");
  assert.equal(v.ok, true);
});
test("verdictFromHealth configured-not-live = 有在册但 ok:false（缺 critical env，仍 preview）", () => {
  const v = verdictFromHealth({ ok: false, missing: ["vapid", "priceSource"], counts: { alerts: 5, subscriptions: 2 } });
  assert.equal(v.level, "configured-not-live");
  assert.equal(v.ok, false);
  assert.deepEqual(v.missing, ["vapid", "priceSource"]);
});
test("verdictFromHealth internal_error → unhealthy", () => {
  const v = verdictFromHealth({ ok: false, warnings: ["internal_error"], counts: { alerts: 0, subscriptions: 0 } });
  assert.equal(v.level, "unhealthy");
  assert.equal(v.ok, false);
  assert.equal(v.error, "internal_error");
});
test("verdictFromHealth ok:false 且无在册（最差态）→ unhealthy + 带 missing", () => {
  const v = verdictFromHealth({ ok: false, missing: ["supabase", "vapid", "priceSource"], counts: { alerts: 0, subscriptions: 0 } });
  assert.equal(v.level, "unhealthy");
  assert.deepEqual(v.missing, ["supabase", "vapid", "priceSource"]);
});
test("verdictFromHealth 非对象 / 非 JSON → unhealthy", () => {
  assert.equal(verdictFromHealth(null).level, "unhealthy");
  assert.equal(verdictFromHealth("nope").level, "unhealthy");
});
test("verdictFromHealth ok:false + HTTP 错误（main 的 non-200 路径）→ unhealthy", () => {
  const v = verdictFromHealth({ ok: false, error: "HTTP 401", status: 401 });
  assert.equal(v.level, "unhealthy");
  assert.equal(v.error, "HTTP 401");
});

// ---- exitCodeFor：退出码映射 ----
test("exitCodeFor live → 0", () => {
  assert.equal(exitCodeFor({ level: "live" }), 0);
});
test("exitCodeFor inert → 0；requireLive 时 → 1", () => {
  assert.equal(exitCodeFor({ level: "inert-preview" }), 0);
  assert.equal(exitCodeFor({ level: "inert-preview" }, { requireLive: true }), 1);
});
test("exitCodeFor configured-not-live / unhealthy → 1", () => {
  assert.equal(exitCodeFor({ level: "configured-not-live" }), 1);
  assert.equal(exitCodeFor({ level: "unhealthy" }), 1);
});
test("exitCodeFor 其它/未识别 level → 2", () => {
  assert.equal(exitCodeFor({ level: "unreachable" }), 2);
});