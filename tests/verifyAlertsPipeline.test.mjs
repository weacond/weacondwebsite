// tests/verifyAlertsPipeline.test.mjs — 价格告警管线「线上探针」的纯判定单测（不触网、不读密钥）。
// 覆盖 healthUrl / resolveProbeUrl / verdictFromHealth / exitCodeFor 四个纯函数。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  healthUrl,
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

// ---- verdictFromHealth：把 health 响应归约成人话结论 ----
test("verdictFromHealth live = 配齐且有在册", () => {
  const v = verdictFromHealth({ ok: true, configured: true, live: true, missing: [] });
  assert.equal(v.level, "live");
  assert.equal(v.ok, true);
});
test("verdictFromHealth inert = 配好但无在册订阅/告警（正常无活儿）", () => {
  const v = verdictFromHealth({ ok: true, configured: false, live: true, missing: [] });
  assert.equal(v.level, "inert-preview");
  assert.equal(v.ok, true);
});
test("verdictFromHealth configured-not-live = 有在册但缺 env 仍 preview", () => {
  const v = verdictFromHealth({ ok: true, configured: true, live: false, missing: ["vapid", "priceSource"] });
  assert.equal(v.level, "configured-not-live");
  assert.deepEqual(v.missing, ["vapid", "priceSource"]);
});
test("verdictFromHealth ok:false / 非对象 → unhealthy", () => {
  assert.equal(verdictFromHealth({ ok: false, error: "HTTP 500" }).level, "unhealthy");
  assert.equal(verdictFromHealth(null).level, "unhealthy");
  assert.equal(verdictFromHealth("nope").level, "unhealthy");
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