// tests/jsonLdCoverage.render.test.mjs — 波十三加固批 II：JSON-LD 全站覆盖守卫
//
// 背景：FaqLd 曾因「dangerouslySetInnerHTML 传给 Head 组件」全站静默丢失 FAQPage
// （contract/verify 等预渲染 HTML 实测为 0）。修复后只手工 grep 验证过——本测试把
// 那次手工排查固化为机器断言，此后任何新页面漏注/回归都会在 CI 现形：
//   ① 泛化覆盖：凡源码含 <FaqLd 的页面，其预渲染 HTML 必须含 FAQPage（全量遍历，
//      不是抽查）。产物缺失/过期时显式 skip（打印原因，非静默）。
//   ② 转义一致性锁：所有把 JSON 序列化直接塞进 ld+json 的调用点必须做 '<' 转义
//      （防 </script> 闭合注入）。锁 CalcLd 与 putseller（历史上仅有的两处裸 stringify）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── ① 泛化覆盖 ──
const pagesDir = path.join(ROOT, "pages");
const faqPages = fs.readdirSync(pagesDir)
  .filter((f) => f.endsWith(".js") && !f.startsWith("_") && read(`pages/${f}`).includes("<FaqLd"))
  .map((f) => `/${f.replace(/\.js$/, "")}`);

const htmlOf = (p) => path.join(ROOT, ".next", "server", "pages", `${p.slice(1)}.html`);
function skipReason() {
  if (!fs.existsSync(path.join(ROOT, ".next"))) return "缺少 .next——先跑 npm run build";
  const missing = faqPages.filter((p) => !fs.existsSync(htmlOf(p)));
  if (missing.length) return `预渲染产物缺失（${missing.slice(0, 3).join(", ")}…）——先跑 npm run build`;
  const stale = faqPages.find((p) => {
    const htmlMtime = fs.statSync(htmlOf(p)).mtimeMs;
    const srcMtime = fs.statSync(path.join(ROOT, `pages${p}.js`)).mtimeMs;
    const compMtimes = ["components/FaqLd.js", "lib/jsonLd.js"].map((c) => fs.statSync(path.join(ROOT, c)).mtimeMs);
    return Math.max(...compMtimes) > htmlMtime || srcMtime > htmlMtime;
  });
  return stale ? `预渲染产物旧于源码（${stale}）——先跑 npm run build` : false;
}

assert.ok(faqPages.length >= 20, `FaqLd 使用页面应 >=20（实测 ${faqPages.length}），扫描逻辑可能失效`);

test(`泛化覆盖：全部 ${faqPages.length} 个 FaqLd 页面的预渲染 HTML 都含 FAQPage（杜绝静默丢失回归）`, {
  skip: skipReason() || false,
}, () => {
  for (const p of faqPages) {
    const html = fs.readFileSync(htmlOf(p), "utf8");
    assert.ok(html.includes("FAQPage"), `${p}：FaqLd 在源码中使用，但预渲染 HTML 无 FAQPage（FaqLd 静默丢失回归？）`);
    assert.ok(html.includes('"@type": "Question"') || html.includes('"@type":"Question"'),
      `${p}：FAQPage 缺 Question 条目`);
  }
});

// ── ② 转义一致性锁（源码层，恒跑不依赖产物）──
test("JSON-LD 转义一致性：裸 JSON.stringify 进 ld+json 的调用点必须 '<' 转义", () => {
  for (const rel of ["components/CalcLd.js", "pages/putseller.js"]) {
    const src = read(rel);
    // 锁：serialize 后紧跟 .replace(/</g, "\\u003c")——两处历史上均为裸 stringify
    assert.match(src, /JSON\.stringify\([\s\S]*?\)\.replace\(\/<\/g,\s*"\\\\u003c"\)/,
      `${rel}：ld+json 序列化必须做 '<' 转义（防 </script> 闭合注入）`);
  }
  // 全站扫描：凡是 dangerouslySetInnerHTML 且 type=ld+json 且内容走 JSON.stringify 的，
  // 必须出现在上面已锁的文件里（新增裸调用点会在此现形——对照下方白名单机制）。
  const offenders = [];
  for (const dir of ["pages", "components", "lib"]) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      if (!f.endsWith(".js")) continue;
      const src = read(`${dir}/${f}`);
      if (!src.includes("application/ld+json") || !src.includes("JSON.stringify")) continue;
      // 已锁文件跳过；其余文件必须经 lib/jsonLd 的 toScript/toLdString（自带转义）
      const locked = ["components/CalcLd.js", "pages/putseller.js"];
      if (locked.includes(`${dir}/${f}`)) continue;
      const usesLibHelper = /toScript|toLdString/.test(src);
      const rawStringifyIntoLd = /dangerouslySetInnerHTML=\{\{[^}]*JSON\.stringify/.test(src);
      if (rawStringifyIntoLd && !usesLibHelper) offenders.push(`${dir}/${f}`);
    }
  }
  assert.deepEqual(offenders, [], `发现未转义的裸 JSON.stringify→ld+json 调用点：${offenders.join(", ")}`);
});