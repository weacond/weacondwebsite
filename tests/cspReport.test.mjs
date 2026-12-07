// tests/cspReport.test.mjs — 契约守护 §0{ffff} CSP 报告收集链路
//   lib/cspReport.js（纯解析核心） + pages/api/csp-report.js（Edge sink 端点）
//   + next.config.js 的 report-uri 接线（在 tests/nextConfig.test.mjs 断言）。
//
// 镜像 webVitalsApi.test.mjs / errors.test.mjs 范式：仅覆盖【无网络确定性】分支。
//   解析核心：传统 csp-report / reports+json 双格式、截断上限、单请求封顶 + dropped、
//             非法输入绝不抛错、script-sample/referrer 丢弃（隐私最小化）。
//   端点契约：非 POST→405 / 合法→204（落日志 evt=csp_violation）/ 非法→422（不回显内容）/
//             超 IP 限流→429（带 Retry-After；低频观测默认 30/min，此处设 5 加速）。
// 环境隔离：清除 CSP_REPORT_SINK_URL / CSP_REPORT_RATE_LIMIT_PER_MIN 走无凭证降级路径。
import test from "node:test";
import assert from "node:assert/strict";
import cspHandler from "../pages/api/csp-report.js";
import {
  parseCspReports,
  normalizeCspViolation,
  LIMITS,
  MAX_REPORTS_PER_REQUEST,
} from "../lib/cspReport.js";

// 模拟 Next API res：status() 链式、json() 记体、setHeader 记头（toEdge 会镜像回此 res）
function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(k, v) {
      res.headers[k] = v;
      return res;
    },
    status(c) {
      res.statusCode = c;
      return res;
    },
    json(o) {
      res.body = o;
      return this;
    },
    end() {
      return this;
    },
  };
  return res;
}

// 每个测试用唯一 IP，开新桶，互不串扰
const uniqIp = () => "rl-csp-" + Math.random().toString(36).slice(2);

function clearEnv() {
  delete process.env.CSP_REPORT_SINK_URL;
  delete process.env.CSP_REPORT_RATE_LIMIT_PER_MIN;
}

// 捕获 console.log（logStructured 默认 logger），返回捕获行 + 还原函数
function captureLog() {
  const orig = console.log;
  const lines = [];
  console.log = (...a) => lines.push(a.map(String).join(" "));
  return { lines, restore: () => { console.log = orig; } };
}

// 一条最小合法的传统格式违规报告
function legacyReport(over = {}) {
  return {
    "csp-report": {
      "document-uri": "https://weacond.com/options",
      "violated-directive": "img-src",
      "blocked-uri": "https://evil.example.com/x.png",
      "effective-directive": "img-src",
      "original-policy": "default-src 'self'; img-src 'self';",
      disposition: "report",
      ...over,
    },
  };
}

// 注意：_limiter 是模块级惰性单例，【首个】handler 调用即用当时的 env 缓存限流值。
// 故 429 用例必须在【任何】handler 调用之前运行并设 env（与 webVitalsApi.test.mjs 同款约束）。

test("csp-report: 超 IP 限流 → 429（带 Retry-After；观测低频默认 30/min，此处设 5）", async () => {
  clearEnv();
  process.env.CSP_REPORT_RATE_LIMIT_PER_MIN = "5";
  try {
    const ip = uniqIp();
    let last;
    for (let i = 8; i > 0; i--) {
      const res = makeRes();
      await cspHandler(
        { method: "POST", headers: { "cf-connecting-ip": ip }, body: legacyReport() },
        res
      );
      last = res;
    }
    assert.equal(last.statusCode, 429, "超过 5/min 后应 429");
    assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
  } finally {
    clearEnv();
  }
});
test("解析: 传统 csp-report 格式 → 归一化 camelCase 字段", () => {
  const r = parseCspReports(legacyReport());
  assert.equal(r.ok, true);
  assert.equal(r.reports.length, 1);
  assert.equal(r.reports[0].documentURI, "https://weacond.com/options");
  assert.equal(r.reports[0].violatedDirective, "img-src");
  assert.equal(r.reports[0].blockedURI, "https://evil.example.com/x.png");
  assert.equal(r.reports[0].disposition, "report");
  assert.equal(r.dropped, 0);
});

test("解析: reports+json（report-to 形态，type=cspl）宽容支持", () => {
  const body = [
    { type: "cspl", body: { "document-uri": "https://weacond.com/", "violated-directive": "script-src", "blocked-uri": "inline" } },
    { type: "cspl", body: { "document-uri": "https://weacond.com/", "violated-directive": "connect-src", "blocked-uri": "https://x.example.com" } },
  ];
  const r = parseCspReports(body);
  assert.equal(r.ok, true);
  assert.equal(r.reports.length, 2);
  assert.equal(r.reports[1].violatedDirective, "connect-src");
});

test("解析: 非法输入绝不抛错 → { ok:false, error:'invalid_report' }", () => {
  for (const bad of [null, undefined, "str", 42, {}, [], [{ foo: 1 }], [{ type: "cspl", body: null }]]) {
    const r = parseCspReports(bad);
    assert.equal(r.ok, false, `应拒绝 ${JSON.stringify(bad)}`);
    assert.equal(r.error, "invalid_report");
  }
});

test("解析: 截断上限（URI 500 / 策略 2000）+ 单请求封顶（20 条，超出计 dropped）", () => {
  const longUri = "x".repeat(LIMITS.uri + 300);
  const r1 = parseCspReports(legacyReport({ "blocked-uri": longUri, "original-policy": "y".repeat(LIMITS.policy + 100) }));
  assert.equal(r1.ok, true);
  assert.ok(r1.reports[0].blockedURI.length <= LIMITS.uri + "…(truncated)".length, "URI 应截断");
  assert.match(r1.reports[0].blockedURI, /…\(truncated\)$/);
  assert.ok(r1.reports[0].originalPolicy.length <= LIMITS.policy + "…(truncated)".length, "策略应截断");
  const many = Array.from({ length: 25 }, () => ({
    type: "cspl",
    body: { "document-uri": "https://weacond.com/", "violated-directive": "img-src", "blocked-uri": "https://x.example.com" },
  }));
  const r2 = parseCspReports(many);
  assert.equal(r2.ok, true);
  assert.equal(r2.reports.length, MAX_REPORTS_PER_REQUEST);
  assert.equal(r2.dropped, 5, "超限条目应计入 dropped（诚实上报，不静默）");
});

test("解析: script-sample / referrer 被丢弃（隐私最小化）；缺键字段容忍", () => {
  const r = parseCspReports(legacyReport({ "script-sample": "secret-inline-code", referrer: "https://priv.example.com/?q=1" }));
  assert.equal(r.ok, true);
  const rec = r.reports[0];
  assert.ok(!("scriptSample" in rec) && !("script-sample" in rec), "script-sample 不应进记录");
  assert.ok(!("referrer" in rec), "referrer 不应进记录");
  const r2 = parseCspReports({ "csp-report": { "violated-directive": "img-src" } });
  assert.equal(r2.ok, true, "仅一个键字段也应有效");
  assert.equal(normalizeCspViolation(null), null);
  assert.equal(normalizeCspViolation(["a"]), null);
  assert.equal(normalizeCspViolation({ "document-uri": "  " }), null, "全空白键字段 → 无效");
});

test("端点: 非 POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await cspHandler({ method: "GET", headers: { "cf-connecting-ip": uniqIp() } }, res);
  assert.equal(res.statusCode, 405);
});

test("端点: 合法传统报告 → 204 + 落日志 evt=csp_violation + no-store/noindex 头", async () => {
  clearEnv();
  const cap = captureLog();
  try {
    const res = makeRes();
    await cspHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: legacyReport() },
      res
    );
    assert.equal(res.statusCode, 204, "应 204 No Content（fire-and-forget）");
    assert.equal(res.headers["Cache-Control"], "no-store");
    assert.equal(res.headers["Robots"], "noindex, nofollow");
  } finally {
    cap.restore();
  }
  assert.ok(
    cap.lines.some((l) => l.includes('"evt":"csp_violation"')),
    "应落结构化日志 evt=csp_violation"
  );
  assert.ok(
    cap.lines.some((l) => l.includes("img-src")),
    "日志应含违规指令（观察期调策略所需）"
  );
});

test("端点: 25 条批量 → 204 且落 csp_violation_dropped（诚实上报丢弃数）", async () => {
  clearEnv();
  const cap = captureLog();
  try {
    const many = Array.from({ length: 25 }, () => ({
      type: "cspl",
      body: { "document-uri": "https://weacond.com/", "violated-directive": "img-src", "blocked-uri": "https://x.example.com" },
    }));
    const res = makeRes();
    await cspHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: many }, res);
    assert.equal(res.statusCode, 204);
  } finally {
    cap.restore();
  }
  assert.ok(
    cap.lines.some((l) => l.includes('"evt":"csp_violation_dropped"') && l.includes('"dropped":5')),
    "应落 dropped=5 的诚实日志"
  );
});

test("端点: 非法 body → 422 invalid_report（不回显请求内容）", async () => {
  clearEnv();
  const res = makeRes();
  await cspHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { evil: "should-not-echo" } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body && res.body.error, "invalid_report");
  assert.ok(!JSON.stringify(res.body).includes("should-not-echo"), "错误响应绝不回显请求内容");
});

test("守护: 端点导出为函数 + 解析核心导出齐备（防重构静默破坏）", () => {
  assert.equal(typeof cspHandler, "function", "默认导出应为 toEdge 包装的 handler");
  assert.equal(typeof parseCspReports, "function");
  assert.equal(typeof normalizeCspViolation, "function");
  assert.equal(MAX_REPORTS_PER_REQUEST, 20);
  assert.equal(LIMITS.uri, 500);
});