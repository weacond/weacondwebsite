// tests/_headers.test.mjs — public/_headers（Cloudflare Pages 边缘响应头事实来源）回归守卫
//
// 背景：@cloudflare/next-on-pages 不应用 next.config.js 的 headers()——生产边缘真正生效
//   的是本文件（public/_headers 随静态产物部署、CF 边缘读取）。曾存在两个真实缺口：
//     1) 强制窄 CSP 的 connect-src 只放行 supabase/stripe → 本地 AI 的模型 CDN
//        （raw.githubusercontent.com/mlc-ai/...，见 lib/ai.js 头注）与 wss 实时行情被静默拦截；
//     2) 缺 HSTS（next.config 注释声称「金融站必备」，但边缘从未生效）。
//   修复 = 与 next.config 的 report-only 基线同覆盖（零破坏 + report-uri 观测），
//   升级为强执行仍是运营方观察期后的决策（与 next.config 注释的设计一致）。
// 守卫项（约定 #3：单一事实来源 + 测试同步）：
//   - 4 基础安全头 + HSTS 齐备；
//   - CSP 为 report-only（无强执行 CSP 行），且覆盖 connect-src https:/wss:、worker-src blob:、
//     script-src js.stripe.com、report-uri /api/csp-report；
//   - 与 next.config 的 CSP-RO 关键指令一致（connect-src / worker-src / style-src / default-src）
//     及 5 个安全头值一致；
//   - 缓存规则：/_next/static/* immutable 一年、/sw.js no-cache（service worker 更新可达）；
//   - /ebooks/* 与 /ebooks/preview/* 的 noindex 规则保留。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
// 本文件在 tests/ 顶层 → 上跳一级即仓库根（tests/deploy/ 下的守卫才需两级）。
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// 解析 _headers：非缩进行 = 路径规则；缩进行 = key: value
function parseHeaders() {
  const text = fs.readFileSync(path.join(ROOT, "public", "_headers"), "utf8");
  const blocks = [];
  let cur = null;
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    if (!/^\s/.test(raw)) {
      cur = { path: raw.trim(), headers: {} };
      blocks.push(cur);
    } else {
      assert.ok(cur, `缩进头行前应有路径规则: ${raw}`);
      const i = raw.indexOf(":");
      assert.ok(i > 0, `头行格式应为 key: value → ${raw}`);
      cur.headers[raw.slice(0, i).trim()] = raw.slice(i + 1).trim();
    }
  }
  return blocks;
}

const blocks = parseHeaders();
const blockOf = (p) => blocks.find((b) => b.path === p);

test("_headers 全局块：4 基础安全头 + HSTS 齐备", () => {
  const b = blockOf("/*");
  assert.ok(b, "应存在 /* 全局规则块");
  const h = b.headers;
  assert.equal(h["X-Content-Type-Options"], "nosniff");
  assert.equal(h["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(h["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.equal(h["Permissions-Policy"], "camera=(), microphone=(), geolocation=()");
  assert.ok(h["Strict-Transport-Security"], "边缘必须生效 HSTS（曾缺失）");
  assert.match(h["Strict-Transport-Security"], /max-age=31536000/);
  assert.match(h["Strict-Transport-Security"], /includeSubDomains/);
});

test("_headers CSP 为 report-only 且覆盖真实客户端需求（模型 CDN / wss / stripe / worker）", () => {
  const h = blockOf("/*").headers;
  assert.ok(!("Content-Security-Policy" in h), "不应存在强执行 CSP（观察期后由运营方升级）");
  const csp = h["Content-Security-Policy-Report-Only"];
  assert.ok(csp, "应存在 report-only CSP");
  assert.match(
    csp,
    /connect-src 'self' https: wss:/,
    "connect-src 须放行 https/wss（模型 CDN raw.githubusercontent + wss 行情）"
  );
  assert.match(csp, /worker-src 'self' blob:/, "worker-src 须放行 blob（web-llm worker）");
  assert.match(
    csp,
    /script-src 'self' 'unsafe-inline' 'unsafe-eval' https:\/\/js\.stripe\.com/,
    "script-src 须含 Stripe"
  );
  assert.match(csp, /report-uri \/api\/csp-report/, "须带观测端点");
});

test("_headers 与 next.config 的 CSP-RO 关键指令及安全头一致（单一事实来源同步）", async () => {
  const config = require("../next.config.js");
  const routes = await config.headers();
  const map = {};
  for (const r of routes) for (const hh of r.headers) map[hh.key] = hh.value;
  const dev = map["Content-Security-Policy-Report-Only"];
  const prod = blockOf("/*").headers["Content-Security-Policy-Report-Only"];
  for (const directive of ["connect-src", "worker-src", "style-src", "default-src"]) {
    const pick = (s) => (s.match(new RegExp(directive + "[^;]*")) || [""])[0];
    assert.equal(pick(prod), pick(dev), `${directive} 指令 dev/prod 应一致`);
  }
  for (const key of [
    "Strict-Transport-Security",
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Referrer-Policy",
    "Permissions-Policy",
  ]) {
    assert.equal(blockOf("/*").headers[key], map[key], `${key} dev/prod 应一致`);
  }
});

test("_headers 缓存规则：/_next/static/* immutable、/sw.js no-cache", () => {
  const staticRule = blockOf("/_next/static/*");
  assert.ok(staticRule, "应有 /_next/static/* 缓存规则（哈希产物长缓存）");
  assert.equal(staticRule.headers["Cache-Control"], "public, max-age=31536000, immutable");
  const swRule = blockOf("/sw.js");
  assert.ok(swRule, "应有 /sw.js 缓存规则");
  assert.equal(swRule.headers["Cache-Control"], "no-cache");
});

test("_headers 保留 /ebooks noindex 规则", () => {
  for (const p of ["/ebooks/*", "/ebooks/preview/*"]) {
    const b = blockOf(p);
    assert.ok(b, `应有 ${p} 规则`);
    assert.equal(b.headers["X-Robots-Tag"], "noindex, nofollow");
  }
});