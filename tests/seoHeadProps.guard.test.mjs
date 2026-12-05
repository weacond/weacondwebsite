// tests/seoHeadProps.guard.test.mjs — 守卫：每个 <SeoHead> 调用必须传 title= 与 description=
//
// 为什么有牙：SeoHead 组件只解构 { title, description, path, type }（见 components/SeoHead.js）。
//   若调用方传了别的 props（slug/lang/category）却漏掉 title/description，lib/seo.js 的
//   openGraphMeta 会把 og:title 渲染成字面量 "undefined — Weacond" + 空 og:description——
//   公开可索引页的社交分享预览（OG/Twitter）与搜索摘要全废。
//   曾有 7 个指标页（adx/aroon/cci/osc-compare/stochastic/supertrend/williams）写成
//   <SeoHead path slug lang category/>，正属此类。已修复为
//   <SeoHead title={L.title} description={L.intro} path=.../>，本守卫锁死该不变量防回归。
//
// 实现：捕获每个 <SeoHead .../> 元素（非贪婪到首个 />），断言其含 title= 与 description=。
//   源码层子串在场，抗格式漂移、不触网。半径=pages/（页面级 SEO 所在；SeoHead 定义在
//   components/ 但调用只在页面）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 返回该源码里「坏」的 SeoHead 调用（缺 title= 或 description= 者），附元素文本便于定位。
function seoHeadViolations(src) {
  const out = [];
  const re = /<SeoHead[\s\S]*?\/>/g; // 非贪婪到首个自闭合 />
  let m;
  while ((m = re.exec(src)) !== null) {
    const el = m[0];
    const hasTitle = /\btitle=/.test(el);
    const hasDesc = /\bdescription=/.test(el);
    if (!hasTitle || !hasDesc) out.push(el.replace(/\s+/g, " ").slice(0, 110));
  }
  return out;
}

test("§seo{seoHeadProps} pages/ 每个 <SeoHead> 均传 title= + description=", () => {
  const dirPath = path.join(root, "pages");
  const files = fs
    .readdirSync(dirPath, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".js") || f.endsWith(".jsx"));
  const all = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(dirPath, f), "utf8");
    for (const v of seoHeadViolations(src)) all.push(`pages/${f}: ${v}`);
  }
  assert.deepEqual(
    all,
    [],
    "存在缺 title=/description= 的 <SeoHead>（og:title 会渲染成 'undefined — Weacond'，社交预览/SEO 受损）：\n" + all.join("\n")
  );
});

// 守卫有效性（正向对照）：坏调用被抓出 + 正确范式不误报
test("§seo{seoHeadProps} 守卫有效性：坏调用被抓 + 正确范式不误报", () => {
  // 坏：传 slug/lang/category 却漏 title/description（7 页原 bug 形态）
  assert.ok(
    seoHeadViolations('<SeoHead\n  path="/adx"\n  slug="adx"\n  lang={lang}\n  category="technical"\n/>').length >= 1,
    "缺 title/description 的 SeoHead 必须被抓出"
  );
  // 坏：只缺 title（有 description）
  assert.ok(
    seoHeadViolations('<SeoHead description={L.subtitle} path="/x" />').length >= 1,
    "缺 title= 应被抓出"
  );
  // 好：macd 范式（title + description + path）
  assert.equal(
    seoHeadViolations('<SeoHead title={L.title} description={L.subtitle} path="/macd" />').length,
    0,
    "带 title+description 的 SeoHead 不应误报"
  );
  // 好：修复后的 7 页范式（L.intro）
  assert.equal(
    seoHeadViolations('<SeoHead title={L.title} description={L.intro} path="/adx" />').length,
    0,
    "修复范式（L.intro）不应误报"
  );
  // 好：多行正确调用（属性换行）也不误报
  assert.equal(
    seoHeadViolations('<SeoHead\n  title={L.title}\n  description={L.subtitle}\n  path="/x"\n/>').length,
    0,
    "多行正确调用不应误报"
  );
});
