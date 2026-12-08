// e2e/a11y.spec.mjs — 全站可访问性高信号审计（功能波六）
// 全量覆盖（禁止抽查）：pages/ 下每个页面路由逐一扫描（动态路由取具体样例）。
// 测量自证（防静默假绿）：先对含已知违规的 data: fixture 跑同一审计函数，六类必须全命中；
// 另有路由数防缩水守卫（清单坏掉 → 守卫红，不许「全过=没扫到」）。
// 六类高信号低误报：html[lang] / img[alt] / button 可达名 / a 可达名 / 表单控件标签 / iframe[title]。
// 快照语义：load + 300ms（hydration 早期）；晚渲染控件不在本审计承诺面内（组件级 a11y 由 Lighthouse 覆盖）。
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOK_CATALOG } from "../lib/stripe.js";
import { DEFAULT_UNIVERSE } from "../lib/signalApi.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// 注入页面上下文的审计函数（Playwright 序列化约束：纯函数、无外部闭包引用）
function a11yAudit() {
  const v = [];
  // 无障碍树之外（aria-hidden / hidden / display:none）的控件不暴露给 AT，无「可达名」义务——
  // 蜜罐字段（digest 的 type=text name=website）正是此类；跳过以免假阳性，页面零改动。
  const exposed = (el) =>
    !el.closest('[aria-hidden="true"], [hidden]') && getComputedStyle(el).display !== "none";
  const nameOf = (el) => {
    const t = (el.textContent || "").trim();
    if (t) return t;
    const al = el.getAttribute("aria-label");
    if (al && al.trim()) return al;
    if (el.getAttribute("aria-labelledby")) return "labelledby";
    const img = el.querySelector("img[alt]");
    if (img) return img.getAttribute("alt") || "";
    const svgTitle = el.querySelector("svg title");
    if (svgTitle) return svgTitle.textContent || "";
    return "";
  };
  const html = document.documentElement;
  if (!html || !(html.getAttribute("lang") || "").trim()) v.push("html:lang-missing");
  for (const img of document.querySelectorAll("img")) {
    if (exposed(img) && !img.hasAttribute("alt")) v.push(`img:alt-missing src=${(img.getAttribute("src") || "").slice(0, 60)}`);
  }
  for (const b of document.querySelectorAll("button")) {
    if (exposed(b) && !nameOf(b)) v.push("button:no-accessible-name");
  }
  for (const a of document.querySelectorAll("a[href]")) {
    if (exposed(a) && !nameOf(a)) v.push(`a:no-accessible-name href=${(a.getAttribute("href") || "").slice(0, 40)}`);
  }
  for (const f of document.querySelectorAll("input, textarea, select")) {
    const type = (f.getAttribute("type") || "").toLowerCase();
    if (["hidden", "submit", "button", "reset"].includes(type)) continue;
    if (!exposed(f)) continue;
    const labelled =
      (f.id && document.querySelector(`label[for="${CSS.escape(f.id)}"]`)) ||
      f.closest("label") ||
      (f.getAttribute("aria-label") || "").trim() ||
      f.getAttribute("aria-labelledby");
    if (!labelled) v.push(`form:${type || f.tagName.toLowerCase()}:no-label name=${f.getAttribute("name") || "?"}`);
  }
  for (const fr of document.querySelectorAll("iframe")) {
    if (exposed(fr) && !(fr.getAttribute("title") || "").trim()) v.push("iframe:title-missing");
  }
  return v;
}

// 路由枚举：扫 pages/（跳过 api/ 与 _app/_document/404/500）；动态段取具体样例（单一事实源 lib）
function routeList() {
  const out = [];
  const walk = (dir, base) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "api") continue;
        walk(p, `${base}/${ent.name}`);
      } else if (ent.name.endsWith(".js")) {
        const name = ent.name.replace(/\.js$/, "");
        if (["_app", "_document", "404", "500"].includes(name)) continue;
        if (name === "index") out.push(base === "" ? "/" : base);
        else out.push(`${base}/${name}`);
      }
    }
  };
  walk(path.join(ROOT, "pages"), "");
  const stratSrc = fs.readFileSync(path.join(ROOT, "pages/strategies.js"), "utf8");
  const stratId = (stratSrc.match(/\/strategies\/([A-Za-z0-9_-]+)/) || [])[1] || "momentum";
  const SAMPLES = {
    "/ebooks/[slug]": `/ebooks/${BOOK_CATALOG[0].slug}`,
    "/signals/[ticker]": `/signals/${DEFAULT_UNIVERSE[0].ticker}`,
    "/strategies/[id]": `/strategies/${stratId}`,
  };
  return [...new Set(out.map((r) => SAMPLES[r] || r))].sort();
}

const ROUTES = routeList();

test("a11y 覆盖度：路由清单 ≥ 125 页（防枚举缩水/静默空扫）", () => {
  expect(ROUTES.length).toBeGreaterThanOrEqual(125);
  expect(ROUTES).toContain("/");
  expect(ROUTES.some((r) => r.startsWith("/ebooks/") && r !== "/ebooks")).toBe(true);
});

test("审计函数自证：含已知违规的 fixture 六类必须全命中（防假绿）", async ({ page }) => {
  const fixture = `<!doctype html><html><head><title>t</title></head><body>
    <img src="/x.png">
    <button><svg viewBox="0 0 1 1"></svg></button>
    <a href="/x"></a>
    <input type="text" name="q">
    <iframe src="/y"></iframe>
  </body></html>`;
  await page.goto("data:text/html;charset=utf-8," + encodeURIComponent(fixture));
  const v = await page.evaluate(a11yAudit);
  expect(v.some((s) => s.startsWith("html:")), "lang 类未命中").toBe(true);
  expect(v.some((s) => s.startsWith("img:")), "img 类未命中").toBe(true);
  expect(v.some((s) => s.startsWith("button:")), "button 类未命中").toBe(true);
  expect(v.some((s) => s.startsWith("a:")), "a 类未命中").toBe(true);
  expect(v.some((s) => s.startsWith("form:")), "form 类未命中").toBe(true);
  expect(v.some((s) => s.startsWith("iframe:")), "iframe 类未命中").toBe(true);
});

for (const href of ROUTES) {
  test(`a11y 审计：${href} 六类零违规`, async ({ page }) => {
    await page.goto(href);
    await page.waitForTimeout(300); // hydration 早期快照
    const v = await page.evaluate(a11yAudit);
    expect(v, `a11y violations on ${href}`).toEqual([]);
  });
}