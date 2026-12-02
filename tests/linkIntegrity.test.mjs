// tests/linkIntegrity.test.mjs — 交叉引用链接完整性（防回归）
//
// 站内增长最快的风险是「A 页链接到 B，但 B 不存在/已改名」。
// 本测试收集三大索引库（toolsIndex / glossary / learningPath）引用的
// 所有内部 href，断言每个都能解析到一个真实存在的 pages/<name>.js。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { allToolHrefs } from "../lib/toolsIndex.js";
import { allRelatedHrefs } from "../lib/glossary.js";
import { allToolHrefs as pathHrefs } from "../lib/learningPath.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.join(__dirname, "..", "pages");
const pages = new Set(fs.readdirSync(pagesDir).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3)));

// 把 href 映射到 pages 文件名：/  -> index，/foo -> foo
function hrefToPage(href) {
  const clean = href.split("?")[0].split("#")[0];
  if (clean === "/" || clean === "") return "index";
  return clean.replace(/^\/+/, "");
}

function collectAll() {
  return [...new Set([...allToolHrefs(), ...allRelatedHrefs(), ...pathHrefs()])];
}

test("所有索引引用的内部 href 都解析到真实页面", () => {
  const hrefs = collectAll();
  assert.ok(hrefs.length > 0, "应收集到一些 href");
  const missing = hrefs.filter((h) => !pages.has(hrefToPage(h)));
  assert.deepEqual(missing, [], `以下 href 无对应页面: ${missing.join(", ")}`);
});

test("新特性页面（regime/stresstest/learning/glossary/performance）均已落地", () => {
  for (const r of ["regime", "stresstest", "learning", "glossary", "performance", "correlation", "montecarlo", "risk", "portfolio"]) {
    assert.ok(pages.has(r), `缺少 pages/${r}.js`);
  }
});

test("索引 href 唯一且均为合法站内路径", () => {
  const hrefs = collectAll();
  assert.equal(new Set(hrefs).size, hrefs.length, "href 去重后应一致（collectAll 已去重，做双重保险）");
  for (const h of hrefs) assert.ok(h.startsWith("/"), `非法 href: ${h}`);
});

// ── 首页精选列表守卫（防回退）──────────────────────────────────────────────
// 首页 pages/index.js 用 zh/en 两份「精选」tools 数组，不依赖 TOOLS 注册表，
// 故新增计算器易被漏同步。这里锁定两件事，防未来回退：
//   (1) 4 个新计算器 dcf/dca/purchasing-power/real-estate 同时出现在 zh+en 精选；
//   (2) 首页所有 href 都能解析到真实页面，防「A 页链 B、B 不存在」类回退。
const indexSrc = fs.readFileSync(path.join(pagesDir, "index.js"), "utf8");

test("首页精选：4 个新计算器已在 zh+en 列表（防回退）", () => {
  for (const slug of ["/dcf", "/dca", "/purchasing-power", "/real-estate"]) {
    const count = (indexSrc.match(new RegExp(`href: "${slug}"`, "g")) || []).length;
    assert.ok(count >= 2, `首页精选中 ${slug} 出现 ${count} 次，应 ≥2（zh+en 各一）`);
  }
});

test("首页精选：所有 href 都解析到真实页面", () => {
  const re = /href[:=]\s*["']\/([^"']+)["']/g;
  const found = new Set();
  let m;
  while ((m = re.exec(indexSrc)) !== null) found.add("/" + m[1]);
  assert.ok(found.size > 0, "应能从首页解析出若干 href");
  const missing = [...found].filter((h) => !pages.has(hrefToPage(h)));
  assert.deepEqual(missing, [], `首页存在无法解析的 href: ${missing.join(", ")}`);
});

// ── Navbar 导航守卫（防回退）────────────────────────────────────────────────
// Navbar 用 navItems({href, key}) + 双语 labels(zh/en)。新增计算器易只加
// navItems 而漏加翻译（或反之），导致顶栏出现 undefined 文案。这里锁定两件
// 不变式，防未来回退：
//   (1) 每个 navItems 的 key 在 labels.zh 与 labels.en 各出现一次（共 ≥2 次）；
//   (2) 4 个新计算器 dcf/dca/purchasingPower/realEstate 已接入 navItems。
const navSrc = fs.readFileSync(path.join(__dirname, "..", "components", "Navbar.js"), "utf8");

function navItemKeys(src) {
  const start = src.indexOf("const navItems = [");
  const end = src.indexOf("];", start);
  assert.ok(start >= 0 && end > start, "应能定位 navItems 数组");
  return [...src.slice(start, end).matchAll(/\bkey:\s*"([^"]+)"/g)].map((m) => m[1]);
}

test("Navbar：每个导航 key 在 zh+en 都有翻译（共 ≥2 次）", () => {
  const keys = navItemKeys(navSrc);
  assert.ok(keys.length > 10, "应解析到一批导航项 key");
  for (const k of new Set(keys)) {
    const labelCount = (navSrc.match(new RegExp(`\\b${k}:\\s*"`, "g")) || []).length;
    assert.ok(labelCount >= 2, `导航 key "${k}" 在 labels 中出现 ${labelCount} 次，应 ≥2（zh+en）`);
  }
});

test("Navbar：4 个新计算器已接入 navItems", () => {
  const keys = new Set(navItemKeys(navSrc));
  for (const k of ["dcf", "dca", "purchasingPower", "realEstate"]) {
    assert.ok(keys.has(k), `navItems 缺少新计算器 key: ${k}`);
  }
});

// ── 防回退：用户可见文案不得残留过期工具数（67 是修复前的硬编码值，现已改为随注册表动态）──
test("源码无过期硬编码工具数（67 个金融计算工具）", () => {
  const files = [
    path.join(__dirname, "..", "pages", "index.js"),
    path.join(__dirname, "..", "lib", "jsonLd.js"),
    path.join(__dirname, "..", "lib", "sitemap.js"),
  ];
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    assert.ok(!src.includes("67 个金融计算工具"), `${f} 残留过期 '67 个金融计算工具'，应改为动态 ${allToolHrefs().length}`);
  }
});

// ── 全页面内部 href 完整性（防 /tools 类回归）─────────────────────────────────────
// 历史缺陷（§0x 已修）：6 个指标页面包屑 href={`/${lang}/tools`} 指向【不存在的 /tools
// 路由】——站点子路由并非 lang 前缀（规范页为 /calculators），而旧测试只扫 index/Navbar +
// 3 个索引库，漏检了各页面内的面包屑。这里扫描【全部 pages/*.js】的内部 href，断言都能解析
// 到真实路由基；并单独锁定「/${lang}/X 子路由误用」这一具体缺陷形态。
const pageFiles = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".js"));
const pageDirs = new Set(
  fs
    .readdirSync(pagesDir)
    .filter((d) => {
      try {
        return fs.statSync(path.join(pagesDir, d)).isDirectory();
      } catch {
        return false;
      }
    }),
);
// 合法路由基 = 顶层页面名 ∪ 动态/子目录名 ∪ api ∪ index（/ 与 /${lang} 归一到 index）
const validBase = new Set([...pages, ...pageDirs, "api", "index"]);

// 归一 href 目标为「路由基」：去 query/fragment → 去 ${...} 模板段 → 取首段。
//   / 与 /${lang} → index；/ebooks/${s} → ebooks；/api/x → api；/tools → tools（不存在 → 判失败）
function normalizeHrefTarget(raw) {
  let t = String(raw).trim();
  if (t === "#" || t === "") return null;
  if (/^(https?:|mailto:|tel:)/.test(t)) return null; // 外链 / 邮箱 / 电话，跳过
  const pathOnly = t.split("?")[0].split("#")[0];
  // 公共资源（manifest.json / icons/*.png / favicon … 带文件扩展名）非页面路由，跳过
  if (/\.[A-Za-z0-9]{2,4}$/.test(pathOnly)) return null;
  t = pathOnly.replace(/\$\{[^}]*\}/g, ""); // ${lang}、${s.id}、${encodeURIComponent(x)} 等 → 空
  if (t === "/" || t === "") return "index";
  const first = t.replace(/^\/+/, "").replace(/\/+$/, "").split("/")[0];
  return first || null;
}

// 收集页面内 href 目标（覆盖三类书写：href="x" / href={"/x"} / href={`/x`}）
function collectPageHrefs(src) {
  const forms = [/href=\{["']([^"']+)["']\}/g, /href=["']([^"']+)["']/g, /href=\{`([^`]*)`\}/g];
  const raws = [];
  for (const re of forms) {
    let m;
    while ((m = re.exec(src)) !== null) raws.push(m[1]);
  }
  return raws;
}

test("全页面内部 href 都解析到真实路由基（防 /tools 类回归）", () => {
  const missing = [];
  for (const f of pageFiles) {
    const src = fs.readFileSync(path.join(pagesDir, f), "utf8");
    for (const raw of collectPageHrefs(src)) {
      const base = normalizeHrefTarget(raw);
      if (base == null) continue; // 外链 / 锚点，非站内
      if (!validBase.has(base)) missing.push(`${f} → "${raw}"（基 /${base} 不存在）`);
    }
  }
  assert.deepEqual(missing, [], `存在无法解析到真实路由的站内 href: ${missing.slice(0, 25).join(" | ")}`);
});

test("页面不存在误用 lang 前缀的子路由（子路由非 lang 前缀，如 /${lang}/tools）", () => {
  const bad = [];
  for (const f of pageFiles) {
    const src = fs.readFileSync(path.join(pagesDir, f), "utf8");
    const re = /href=\{`\/\$\{lang\}\/([^`]*)`\}/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const seg = m[1].trim();
      if (seg) bad.push(`${f} → /<lang>/${seg}`);
    }
  }
  assert.deepEqual(bad, [], `存在 /<lang>/X 子路由误用（应为字面 /X 或动态目录）: ${bad.join(" | ")}`);
});

// ── 组件 / router.push 内部链接完整性（补 pages 扫描的盲区）──────────────────────
// 历史缺口：上面的「全页面内部 href」只扫 pages/*.js，漏了两类站内链接——
//   (1) components/*.js 里的 <Link>/<a> 内部 href（Footer/Navbar/SignalCard/
//       CookieConsent/MySubmissions 等），未来改坏不会被 pages 扫描抓到；
//   (2) router.push()/router.replace() 程序化导航（登录后跳 /dashboard、回调跳 /login 等），
//       同样不受 href 正则覆盖。这里把这两类也纳入路由基校验，补齐盲区。
const componentFiles = fs
  .readdirSync(path.join(__dirname, "..", "components"))
  .filter((f) => f.endsWith(".js"));

// router.push|replace 首参字符串导航（/login、/dashboard、/ 等）
function collectRouterNav(src) {
  const forms = [/router\.(?:push|replace)\(\s*["'`]([^"'`]+)["'`]/g];
  const raws = [];
  for (const re of forms) {
    let m;
    while ((m = re.exec(src)) !== null) raws.push(m[1]);
  }
  return raws;
}

test("组件内部 href 都解析到真实路由基（补 components 盲区）", () => {
  const missing = [];
  for (const f of componentFiles) {
    const src = fs.readFileSync(path.join(__dirname, "..", "components", f), "utf8");
    for (const raw of collectPageHrefs(src)) {
      const base = normalizeHrefTarget(raw);
      if (base == null) continue;
      if (!validBase.has(base)) missing.push(`${f} → "${raw}"（基 /${base} 不存在）`);
    }
  }
  assert.deepEqual(missing, [], `components 存在无法解析到真实路由的站内 href: ${missing.slice(0, 25).join(" | ")}`);
});

test("router.push/replace 程序化导航都解析到真实路由基（补 nav 盲区）", () => {
  const missing = [];
  const navFiles = [
    ...fs.readdirSync(pagesDir).filter((f) => f.endsWith(".js")),
    ...fs.readdirSync(path.join(__dirname, "..", "components")).filter((f) => f.endsWith(".js")),
  ];
  for (const f of navFiles) {
    let src;
    try {
      src = fs.readFileSync(path.join(pagesDir, f), "utf8");
    } catch {
      src = fs.readFileSync(path.join(__dirname, "..", "components", f), "utf8");
    }
    for (const raw of collectRouterNav(src)) {
      const base = normalizeHrefTarget(raw);
      if (base == null) continue;
      if (!validBase.has(base)) missing.push(`${f} → router.${raw}（基 /${base} 不存在）`);
    }
  }
  assert.deepEqual(missing, []);
});
