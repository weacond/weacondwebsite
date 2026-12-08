import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "..");

// ============================================================================
// 平台契约回归守卫（Platform Migration Invariants）
//
// 把「Cloudflare Pages + R2 + Supabase + Stripe + 浏览器本地 WebGPU AI、
// 已脱钩 Vercel/Notion/Clerk」这一平台裁决编码成自动化不变量。
// 任何误引入被禁平台依赖 / 误删 R2 交付链路 / 误换登录后端，都会让此测试 fail，
// 而非悄悄回退到商用付费平台。
//
// 设计取舍：
//   - 禁「平台依赖」只看 import/require 用法，不看裸单词 → 不误伤注释里的 "notion"/"clerk"。
//   - 不判 wrangler.toml 里的 `.vercel/output/static`：那是 @cloudflare/next-on-pages 的
//     已知中间产物（先走 Vercel 静态格式、再由 CF 改写），非活跃 Vercel 部署；且已被
//     .gitignore 忽略、不进 GitHub。故只判「deploy 脚本走 next-on-pages + wrangler pages deploy（Pages 模式），
//     不跑 vercel deploy / wrangler deploy（Worker 模式）」这一精确不变量。
//   - 不触网、不回显密钥、纯 fs + 正则。
// ============================================================================

const SRC_ROOTS = ["pages", "components", "lib", "contexts"];
const SKIP_DIRS = new Set([
  "node_modules", ".vercel", ".next", ".next-on-pages",
  "private", "data", "__snapshots__", ".git", "public",
]);

function walk(dir, acc) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(full, acc);
    } else if (/\.(mjs|js|jsx|ts|tsx)$/.test(ent.name)) {
      acc.push(full);
    }
  }
  return acc;
}

function sourceFiles() {
  const files = [];
  for (const root of SRC_ROOTS) {
    const abs = path.join(ROOT, root);
    if (fs.existsSync(abs)) walk(abs, files);
  }
  return files;
}

function rel(p) {
  return path.relative(ROOT, p).split(path.sep).join("/");
}
function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}
function readPkg() {
  return JSON.parse(read("package.json"));
}

// 被禁平台（迁移已脱钩）—— 只匹配 import/require 的「实际依赖用法」
const BANNED = [
  { name: "Vercel", re: /@vercel\/|from\s+['"]vercel|require\(\s*['"]vercel/ },
  { name: "Notion", re: /@notionhq|from\s+['"]notion|require\(\s*['"]notion/ },
  { name: "Clerk", re: /@clerk|from\s+['"]clerk|require\(\s*['"]clerk/ },
];

// ---------- 1. 脱钩：源码无被禁平台依赖 ----------
test("平台契约①：源码已脱钩 Vercel/Notion/Clerk（禁 import/require 用法）", () => {
  const violations = [];
  for (const f of sourceFiles()) {
    const text = fs.readFileSync(f, "utf8");
    for (const b of BANNED) {
      if (b.re.test(text)) violations.push(`${rel(f)} :: 仍依赖 ${b.name}`);
    }
  }
  assert.deepEqual(violations, [], "源码仍存在被禁平台依赖：\n" + violations.join("\n"));
});

// ---------- 2. 托管 = Cloudflare Pages（非 Vercel）----------
test("平台契约②：托管 = Cloudflare Pages（wrangler.toml + deploy 脚本走 CF，非 Vercel）", () => {
  const wrangler = read("wrangler.toml");
  assert.match(wrangler, /name\s*=\s*"weacond"/, "wrangler.toml 缺 name = weacond");
  assert.match(wrangler, /nodejs_compat/, "wrangler.toml 缺 nodejs_compat（CF Worker 运行时标志）");
  assert.match(wrangler, /pages_build_output_dir/, "wrangler.toml 缺 pages_build_output_dir（Pages 项目标志）");
  const pkg = readPkg();
  const deployScript = (pkg.scripts && pkg.scripts.deploy) || "";
  assert.match(deployScript, /@cloudflare\/next-on-pages/, "deploy 脚本未走 @cloudflare/next-on-pages");
  assert.match(
    deployScript,
    /wrangler\s+pages\s+deploy/,
    "deploy 脚本未走 wrangler pages deploy（Pages 模式；Worker 模式与 wrangler.toml 的 pages_build_output_dir 互斥）"
  );
  assert.doesNotMatch(deployScript, /vercel\s+deploy/, "deploy 脚本不应跑 vercel deploy");
  assert.doesNotMatch(read("next.config.js"), /\bvercel\b/i, "next.config.js 仍含 Vercel 信号");
});

// ---------- 3. 内容/电子书 = Cloudflare R2（非 Notion）----------
test("平台契约③：内容/电子书走 Cloudflare R2（交付链路齐全，非 Notion）", () => {
  for (const f of [
    "lib/r2.js", "lib/ebookStore.js",
    "pages/api/download.js", "pages/api/ebook-content.js",
    "scripts/enableR2.mjs", "scripts/uploadR2.mjs",
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `缺 R2 交付文件: ${f}`);
  }
  // 职责分工：lib/r2.js = 公开读取 + 索引 + 签名凭证；lib/ebookStore.js = 购买记录 + 签名下载 URL
  const r2 = read("lib/r2.js");
  assert.match(r2, /export function publicUrl/, "lib/r2.js 缺 publicUrl（公开桶 URL）");
  assert.match(r2, /R2_API_TOKEN/, "lib/r2.js 未用 R2_API_TOKEN（签名下载凭证）");
  const store = read("lib/ebookStore.js");
  assert.match(store, /export async function recordPurchase/, "ebookStore 缺 recordPurchase");
  assert.match(store, /export async function getDownloadUrl/, "ebookStore 缺 getDownloadUrl");
  assert.match(store, /export function buildR2DownloadKey/, "ebookStore 缺 buildR2DownloadKey（R2 对象键）");
});

// ---------- 4. 登录/数据 = Supabase（非 Clerk）----------
test("平台契约④：登录/数据 = Supabase（deps 有 supabase，无 clerk）", () => {
  const deps = { ...readPkg().dependencies, ...readPkg().devDependencies };
  assert.ok(deps["@supabase/supabase-js"], "缺 @supabase/supabase-js 依赖");
  for (const k of Object.keys(deps)) {
    assert.ok(!/clerk/i.test(k), `deps 含被禁登录后端: ${k}`);
  }
});

// ---------- 5. 支付 = Stripe ----------
test("平台契约⑤：支付 = Stripe（路由 + REST 直连齐全；死包不得回到 deps）", () => {
  for (const f of ["pages/api/checkout.js", "pages/api/checkout/webhook.js", "lib/stripe.js"]) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `缺 Stripe 路由: ${f}`);
  }
  // 真实集成链路：lib/stripe.js 直连 Stripe REST（api.stripe.com）建 Checkout Session，
  // 前端走 Session URL 重定向；webhook 用手写 HMAC 验签（红线 A）。
  const stripe = read("lib/stripe.js");
  assert.match(stripe, /api\.stripe\.com/, "lib/stripe.js 未直连 Stripe REST（api.stripe.com）");
  // 死依赖治理：重定向式 Checkout 不需要前端 @stripe/stripe-js；REST 直连不需要 Stripe
  // Node SDK（lib/stripe.js 头注明载）。历史教训：两包曾躺在 deps 里零 import，契约⑤却
  // 只断言「存在」——把死重量锁成平台决策。现反向锁死：再引入先回答为什么。
  const deps = { ...readPkg().dependencies, ...readPkg().devDependencies };
  for (const k of ["stripe", "@stripe/stripe-js"]) {
    assert.ok(!deps[k], `deps 重新引入死包 ${k}（重定向 Checkout + REST 直连，见契约⑤注释）`);
  }
});

// ---------- 6. 本地 WebGPU AI（隐私卖点，策略/数据不出设备）----------
test("平台契约⑥：本地 AI = 浏览器 WebGPU/WebLLM（deps + lib/ai.js 推理层齐全）", () => {
  const deps = { ...readPkg().dependencies, ...readPkg().devDependencies };
  assert.ok(deps["@mlc-ai/web-llm"], "缺 @mlc-ai/web-llm（本地推理引擎）依赖");
  const ai = read("lib/ai.js");
  // 函数导出（含 async）
  for (const sym of ["checkWebGPUSupport", "loadLocalModel", "cloudFallback"]) {
    assert.match(ai, new RegExp("export (?:async )?function " + sym), `lib/ai.js 缺函数导出 ${sym}`);
  }
  // 常量导出（模型映射 / 兜底 / 元数据）
  for (const sym of ["MODEL_MAP", "DEFAULT_MODEL", "MODEL_METADATA"]) {
    assert.match(ai, new RegExp("export const " + sym), `lib/ai.js 缺常量导出 ${sym}`);
  }
  // 隐私卖点：本地推理在浏览器 WebGPU，仅失败才云端兜底
  assert.match(ai, /CreateMLCEngine|@mlc-ai\/web-llm/, "lib/ai.js 未接 @mlc-ai/web-llm 本地推理");
  assert.ok(fs.existsSync(path.join(ROOT, "lib/aiRag.js")), "缺 lib/aiRag.js（反幻觉接地层）");
});

// ---------- 7. 法律定位页在场（教育与参考、不代客理财）----------
test("平台契约⑦：法律定位页齐全（隐私/条款/法务内容层）", () => {
  for (const f of ["pages/privacy.js", "pages/terms.js", "lib/legalContent.js"]) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `缺法律页/内容层: ${f}`);
  }
  assert.match(read("lib/legalContent.js"), /不构成投资建议|教育/, "legalContent.js 缺「教育与参考」定位");
});