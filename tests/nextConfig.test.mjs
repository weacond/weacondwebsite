// tests/nextConfig.test.mjs — next.config.js 安全响应头回归测试
//
// 目标：锁死 next.config.js 的 `headers()` 产出——金融站的安全响应头不能被后续重构静默删改。
//   覆盖：
//     1) 既有 4 头（X-Content-Type-Options / X-Frame-Options / Referrer-Policy / Permissions-Policy）
//        值不变；
//     2) 新增 HSTS（Strict-Transport-Security）——金融站 HTTPS 必备，1 年 + includeSubDomains；
//     3) 新增 CSP（只报告模式）——零破坏，覆盖本站 + R2 + 内联 + worker/blob；
//     4) §0{ffff}：CSP-RO 带 report-uri /api/csp-report（报告收集端点已落地，观察期接线）。
//   全断言走 headers() 实际返回（非源码字符串），防「改了头忘了同步」类回归。
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const config = require("../next.config.js");

// 把 headers() 返回的 [{ source, headers:[{key,value}] }] 拍平成 { key: value } 便于断言。
async function flatHeaders() {
  const routes = await config.headers();
  assert.ok(Array.isArray(routes), "headers() 应返回路由数组");
  assert.equal(routes.length, 1, "应仅一条 source='/:path*' 全局规则");
  assert.equal(routes[0].source, "/:path*");
  const map = {};
  for (const h of routes[0].headers) map[h.key] = h.value;
  return map;
}

test("既有 4 安全头值不变", async () => {
  const h = await flatHeaders();
  assert.equal(h["X-Content-Type-Options"], "nosniff");
  assert.equal(h["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(h["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.equal(h["Permissions-Policy"], "camera=(), microphone=(), geolocation=()");
});

test("HSTS：1 年 + includeSubDomains，不加 preload（运营方自定）", async () => {
  const h = await flatHeaders();
  const hsts = h["Strict-Transport-Security"];
  assert.ok(hsts, "必须存在 HSTS 头");
  assert.match(hsts, /max-age=31536000/, "max-age 应为 1 年（31536000s）");
  assert.match(hsts, /includeSubDomains/, "应含 includeSubDomains（覆盖子域）");
  assert.doesNotMatch(hsts, /preload/, "不应含 preload（避免误入 Google 预加载清单）");
});

test("CSP：只报告模式（零破坏），且覆盖本站 + R2 + 内联 + worker/blob", async () => {
  const h = await flatHeaders();
  const csp = h["Content-Security-Policy-Report-Only"];
  assert.ok(csp, "必须存在只报告模式 CSP 头（Report-Only 体现在 key 名）");
  assert.ok(!("Content-Security-Policy" in h), "不应存在强执行 CSP（仅 Report-Only，零破坏）");
  assert.match(csp, /default-src 'self'/, "应设 default-src 'self' 兜底");
  assert.match(csp, /weacond-public\.r2\.cloudflarestorage\.com/, "应放行 R2 图片");
  assert.match(csp, /worker-src 'self' blob:/, "应放行 worker/blob（WebGPU/service worker）");
  assert.match(csp, /connect-src 'self' https: wss:/, "应放行 https/wss 连接（行情/AI/上报）");
  assert.match(
    csp,
    /report-uri \/api\/csp-report/,
    "§0{ffff}：应带 report-uri 指向报告收集端点（观察期数据入口）"
  );
});

test("poweredByHeader 关闭（隐藏 X-Powered-By 指纹）", () => {
  assert.equal(config.poweredByHeader, false);
});

test("6 个安全头齐备（数量断言，防漏项）", async () => {
  const h = await flatHeaders();
  const expected = [
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Referrer-Policy",
    "Permissions-Policy",
    "Strict-Transport-Security",
    "Content-Security-Policy-Report-Only",
  ];
  assert.deepEqual(Object.keys(h).sort(), expected.sort(), "安全头集合应精确匹配");
});
