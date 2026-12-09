// e2e/i18nEn.spec.mjs — EN 模式运行时 CJK 泄漏审计（功能波七）
// 补静态审计 scripts/auditHardcodedCjk.mjs 的自declared盲区：「渲染路径泄漏」——
// 数据对象带 zh/en 对、但某字段被无条件渲染（npv presetLabels 字典键漂移即此类实锤案例）。
// 全量覆盖（禁止抽查）：routeInventory 每路由逐一扫描；动态路由取具体样例。
// 确定性证据：注入 weacond_lang=en 后等 html[lang]="en" 生效（LanguageProvider 客户端纠正），
//   未生效 → 报 en-mode-not-active（与 CJK 泄漏分列，避免 hydration 失败被误记为泄漏）。
// 测量自证：fixture 含已知 CJK（正文+placeholder）必须命中；纯 EN fixture 必须零命中。
// 扫描面：body.innerText（自动排除 display:none 蜜罐）+ placeholder/aria-label/title/img[alt]。
// 豁免：ALLOW 清单每条带理由（专有名词/有意设计），空命中时 ALLOW 不得掩盖扫描失效（自证守卫兜底）。
import { test, expect } from "@playwright/test";
import { routeList } from "./routeInventory.mjs";

// 注入页面上下文的审计函数（Playwright 序列化约束：纯函数、无外部闭包引用）
function enCjkAudit() {
  const hits = [];
  const RE = /[一-鿿]/; // 与 scripts/auditHardcodedCjk.mjs 同口径（CJK 统一表意文字基本区）
  const scan = (text, where) => {
    if (!text || !RE.test(text)) return;
    const i = text.search(RE);
    hits.push(`${where}: …${text.slice(Math.max(0, i - 20), i + 24).replace(/\s+/g, " ")}…`);
  };
  if (document.documentElement.lang !== "en") {
    return ["en-mode-not-active lang=" + (document.documentElement.lang || "?")];
  }
  // 文本扫描用 TreeWalker（非 body.innerText）：可跳过子树——语言切换器（中文/English 选项名
  // 有意设计，Navbar 带 data-lang-switcher 标记）与无障碍树外节点（蜜罐等）。
  const SKIP = '[data-lang-switcher], [aria-hidden="true"], [hidden]';
  if (!document.body) return [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest(SKIP)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    scan(n.nodeValue, `text:${el.tagName.toLowerCase()}`);
  }
  for (const el of document.querySelectorAll("input, textarea")) {
    if (el.closest(SKIP)) continue;
    scan(el.getAttribute("placeholder") || "", `placeholder:${(el.getAttribute("name") || el.tagName.toLowerCase()).slice(0, 24)}`);
  }
  for (const el of document.querySelectorAll("[aria-label]")) {
    if (el.closest(SKIP)) continue;
    scan(el.getAttribute("aria-label") || "", `aria-label:${el.tagName.toLowerCase()}`);
  }
  for (const el of document.querySelectorAll("[title]")) {
    if (el.closest(SKIP)) continue;
    scan(el.getAttribute("title") || "", `title:${el.tagName.toLowerCase()}`);
  }
  for (const el of document.querySelectorAll("img[alt]")) {
    if (el.closest(SKIP)) continue;
    scan(el.getAttribute("alt") || "", "img-alt");
  }
  return [...new Set(hits)];
}

// 豁免清单：{ route, reason, hit?(正则，命中豁免串才豁免) }；route 为精确路由字符串
const ALLOW = [
  {
    route: "/zh",
    reason: "/zh 语言别名页（noindex, nofollow），中文内容有意为之（与静态审计 ALLOW 同源设计）",
  },
];

const ROUTES = routeList();

test("i18n EN 覆盖度：路由清单 ≥ 125 页（防枚举缩水/静默空扫）", () => {
  expect(ROUTES.length).toBeGreaterThanOrEqual(125);
  expect(ROUTES).toContain("/");
  expect(ROUTES.some((r) => r.startsWith("/ebooks/") && r !== "/ebooks")).toBe(true);
});

test("审计函数自证：含已知 CJK 的 fixture 必须命中、纯 EN fixture 必须零命中（防假绿/假红）", async ({ page }) => {
  const bad = `<!doctype html><html lang="en"><head><title>t</title></head><body>
    <p>Fixture marker 中文泄漏样本</p>
    <input type="text" placeholder="中文占位 placeholder">
  </body></html>`;
  await page.setContent(bad);
  const hitsBad = await page.evaluate(enCjkAudit);
  expect(hitsBad.some((h) => h.includes("Fixture marker")), "正文 CJK 未命中").toBe(true);
  expect(hitsBad.some((h) => h.startsWith("placeholder:")), "placeholder CJK 未命中").toBe(true);
  const good = `<!doctype html><html lang="en"><head><title>t</title></head><body>
    <p>Fixture marker English only</p>
    <input type="text" placeholder="English placeholder">
  </body></html>`;
  await page.setContent(good);
  const hitsGood = await page.evaluate(enCjkAudit);
  expect(hitsGood, "纯 EN fixture 误报").toEqual([]);
  // EN 模式未生效必须分列报告（而非静默零命中）
  const zhLang = `<!doctype html><html lang="zh"><head><title>t</title></head><body><p>English</p></body></html>`;
  await page.setContent(zhLang);
  const hitsZh = await page.evaluate(enCjkAudit);
  expect(hitsZh.some((h) => h.startsWith("en-mode-not-active")), "lang 未生效未分列").toBe(true);
});

for (const href of ROUTES) {
  test(`i18n EN 模式零 CJK 泄漏：${href}`, async ({ page }) => {
    await page.addInitScript(() => {
      try { window.localStorage.setItem("weacond_lang", "en"); } catch {}
    });
    await page.goto(href);
    await page.waitForFunction(() => document.documentElement.lang === "en", null, { timeout: 8000 })
      .catch(() => {}); // 未生效由审计函数分列 en-mode-not-active
    await page.waitForTimeout(300); // 语言切换重渲染 + 客户端取数早期快照
    const hits = await page.evaluate(enCjkAudit);
    const allowed = hits.filter((h) =>
      ALLOW.some((a) => a.route === href && (!a.hit || a.hit.test(h)))
    );
    const unallowed = hits.filter((h) => !allowed.includes(h));
    expect(unallowed, `EN-mode CJK leaks on ${href}（ALLOWed: ${allowed.join(" | ") || "none"}）`).toEqual([]);
  });
}