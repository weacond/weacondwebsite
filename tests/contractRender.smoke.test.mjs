// tests/contractRender.smoke.test.mjs — 波十三加固：/contract 渲染层冒烟 + FaqLd 修复锁
//
// 与 contractPage.guard（源码层子串断言）互补：那边锁「页面源码 map 全量渲染规则表」，
// 这边读 next build 的 SSG 预渲染产物 .next/server/pages/contract.html，断言 lib 里每条
// 规则真的进了 HTML——字段映射错列、条件渲染分支错这类 bug 只有渲染层能暴露。
//
// 诚实边界（显式披露，不静默）：
// - 渲染断言依赖构建产物：.next 缺失或产物旧于相关源码时显式 skip（node:test 会打印
//   skip 原因，不是静默通过）。新克隆后先跑 npm run build 即获全量覆盖。
// - 只锁「内容进 HTML」，不锁视觉/布局/可访问性树（那需要 DOM/E2E 基建，另行评估）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMPLIANCE_RULES } from "../lib/complianceRules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const HTML = path.join(ROOT, ".next", "server", "pages", "contract.html");

// 影响 /contract 渲染的源码——任一比产物新 → 产物过期，渲染断言不可信
const RENDER_SOURCES = [
  "pages/contract.js",
  "lib/complianceRules.js",
  "components/Footer.js",
  "components/FaqLd.js",
  "components/StructuredData.js",
  "lib/jsonLd.js",
];

function skipReason() {
  if (!fs.existsSync(HTML)) return "缺少预渲染产物——先跑 npm run build";
  const htmlMtime = fs.statSync(HTML).mtimeMs;
  const stale = RENDER_SOURCES.some((rel) => {
    const p = path.join(ROOT, rel);
    return fs.existsSync(p) && fs.statSync(p).mtimeMs > htmlMtime;
  });
  return stale ? "预渲染产物旧于源码——先跑 npm run build" : false;
}

const reason = skipReason();
const htmlOpts = reason ? { skip: reason } : {};

test("渲染冒烟：lib 全部规则真实出现在 /contract 预渲染 HTML", htmlOpts, () => {
  const html = fs.readFileSync(HTML, "utf8");
  assert.ok(COMPLIANCE_RULES.length >= 7, "规则表至少 7 条");
  for (const r of COMPLIANCE_RULES) {
    assert.ok(html.includes(r.id), `规则 ${r.id} 未出现在 HTML`);
    assert.ok(html.includes(r.banned), `规则 ${r.id} 的禁语字面量（zh）未渲染`);
    assert.ok(html.includes(r.honest), `规则 ${r.id} 的诚实替代表述（zh）未渲染`);
  }
  // 默认语言 zh（LanguageContext useState("zh")——SSG 取默认值）
  assert.ok(html.includes("诚实契约"), "zh 页面标题缺失");
  assert.ok(html.includes("<table"), "禁语清单 <table> 未渲染");
  assert.ok(html.includes("BreadcrumbList"), "面包屑 JSON-LD 缺失");
  assert.ok(
    html.includes('href="/terms"') && html.includes('href="/privacy"') && html.includes('href="/verify"'),
    "相关页链接（terms/privacy/verify）缺失",
  );
});

test("渲染冒烟：禁语字面量只以删除线审查样本形态出现，绝不作为卖点文案", htmlOpts, () => {
  const html = fs.readFileSync(HTML, "utf8");
  // 精确 span 匹配：每个 banned 字面量必须被 line-through 删除线容器包裹。
  // 不能走「首次出现 + 上下文窗口」——禁语可能在依据/豁免说明文字里被引用多次
  // （实测「保本」×4、「zero-risk」×4），锁定精确标记才是稳定断言。
  for (const r of COMPLIANCE_RULES) {
    const marked = `<span class="text-rose-700 line-through decoration-rose-300">${r.banned}</span>`;
    assert.ok(
      html.includes(marked),
      `规则 ${r.id}：禁语「${r.banned}」未处于删除线审查样本容器中（疑似被当成正向文案渲染）`,
    );
  }
});

test("渲染冒烟：FaqLd 修复锁——JSON-LD 必须是 Head 内真实 <script> 子节点（不依赖构建产物，恒跑）", () => {
  // 波十三前 bug：FaqLd 把 dangerouslySetInnerHTML 直接传给 <Head> 组件——React 组件
  // 不消费该 prop，FAQPage JSON-LD 全站静默丢失（contract/verify/terms 预渲染 HTML 实测为 0）。
  // 修复模式 = StructuredData 的正确写法；本测试在源码层锁死，防回归。
  const src = fs.readFileSync(path.join(ROOT, "components", "FaqLd.js"), "utf8");
  assert.match(src, /<script[^>]*type="application\/ld\+json"[^>]*dangerouslySetInnerHTML/,
    "FaqLd 必须在 Head 内渲染真实 script 节点");
  assert.doesNotMatch(src, /<Head\s+dangerouslySetInnerHTML/,
    "禁止把 dangerouslySetInnerHTML 直接传给 Head 组件（波十三前 bug 形态）");
  assert.match(src, /from "\.\.\/lib\/jsonLd"/, "FaqLd 必须复用 lib/jsonLd（单一事实源）");
});

test("渲染冒烟：修复后 FAQPage JSON-LD 真的序列化进预渲染 HTML", htmlOpts, () => {
  const html = fs.readFileSync(HTML, "utf8");
  assert.match(html, /FAQPage/, "FaqLd 修复后 FAQPage 必须出现在静态 HTML（不再依赖客户端注水）");
  assert.match(html, /"Question"/, "FAQPage mainEntity 的 Question 条目缺失");
});