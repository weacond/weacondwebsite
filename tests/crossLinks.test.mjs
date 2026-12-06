// tests/crossLinks.test.mjs — 交叉链接引擎（计算器 ↔ 概念/词典 ↔ MCP ↔ 对比）
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  crossLinksFor,
  hasCrossLinks,
  CONCEPT_BY_TOOL,
  MCP_NAME_BY_SLUG,
  SLUG_BY_MCP_NAME,
  mcpPageHref,
} from "../lib/crossLinks.js";
import { TOOLS as MCP_TOOLS } from "../lib/mcp/tools.js";
import { getToolBySlug } from "../lib/toolsIndex.js";
import { getGlossaryTerm } from "../lib/glossary.js";

// MCP 工具名集合（反向校验：引擎里引用的 MCP 名必须真实存在）
const MCP_NAMES = new Set(MCP_TOOLS.map((t) => t.name));
const PAGES = path.join(process.cwd(), "pages");
const mappedSlugs = Object.keys(MCP_NAME_BY_SLUG);

// 1) 引擎引用的每个 MCP 名都必须存在于 MCP 注册表（防改名/拼写脱节）
test("MCP_NAME_BY_SLUG 里每个 slug 的 MCP 名都存在于 MCP 注册表", () => {
  for (const slug of mappedSlugs) {
    const name = MCP_NAME_BY_SLUG[slug];
    assert.ok(MCP_NAMES.has(name), `${slug} → MCP 名「${name}」不在 MCP 注册表`);
    const m = crossLinksFor(slug).mcp;
    assert.equal(m.length, 1, `${slug} 应有 1 个 MCP 工具`);
    assert.ok(m[0].title && m[0].titleEn, `${slug} 的 MCP 项缺双语标题`);
  }
});

// 2) 「接入」不变量：每个有页面文件的映射 slug 都必须在页面里渲染 <CrossLinks slug=...>
test("每个有页面的映射 slug 都接入了 <CrossLinks> 渲染", () => {
  for (const slug of mappedSlugs) {
    const file = path.join(PAGES, slug + ".js");
    if (!fs.existsSync(file)) continue; // 无页面则不强制接入
    const src = fs.readFileSync(file, "utf8");
    assert.ok(
      src.includes(`<CrossLinks slug="${slug}" />`),
      `${slug} 在 MCP_NAME_BY_SLUG 中但页面未渲染 <CrossLinks slug="${slug}" />`
    );
    assert.ok(
      src.includes("import CrossLinks from \"../components/CrossLinks\""),
      `${slug} 渲染了 CrossLinks 但缺少 import`
    );
  }
});

// 3) compare 兄弟 slug 必须解析到真实计算器页（防悬空链接）
test("所有 compare 兄弟都解析到真实计算器页", () => {
  for (const slug of mappedSlugs) {
    for (const c of crossLinksFor(slug).compare) {
      assert.ok(getToolBySlug(c.slug), `compare 兄弟 /${c.slug} 不存在`);
      assert.equal(c.href, "/" + c.slug, "compare href 与 slug 一致");
    }
  }
});

// 4) 交叉链接 href 不悬空：/glossary、/mcp 是真实页面；compare 必须解析到注册表计算器
test("所有交叉链接 href 不悬空", () => {
  for (const slug of mappedSlugs) {
    const c = crossLinksFor(slug);
    for (const x of [...c.concepts, ...c.mcp, ...c.compare]) {
      const ok =
        x.href === "/glossary" ||
        x.href === "/mcp" ||
        getToolBySlug(String(x.href).replace(/^\//, ""));
      assert.ok(ok, `${slug} 的交叉链接 ${x.href} 悬空`);
    }
  }
});

// 5) 容错：未知 slug 返回全空；/ 前缀归一；hasCrossLinks 正确
test("未知 slug 返回全空 + hasCrossLinks 判断", () => {
  const empty = crossLinksFor("nonexistent-tool");
  assert.deepEqual(empty, { concepts: [], mcp: [], compare: [] });
  assert.equal(hasCrossLinks("nonexistent-tool"), false);
  assert.equal(hasCrossLinks("dcf"), true);
  assert.equal(
    crossLinksFor("/dcf").mcp.length,
    crossLinksFor("dcf").mcp.length,
    "/ 前缀归一"
  );
});

// 6) 反向闭环：SLUG_BY_MCP_NAME 是 MCP_NAME_BY_SLUG 的逆映射（round-trip 一致）
test("SLUG_BY_MCP_NAME 是 MCP_NAME_BY_SLUG 的逆映射", () => {
  const names = Object.values(MCP_NAME_BY_SLUG);
  assert.equal(names.length, new Set(names).size, "MCP 名应唯一（逆映射才成立）");
  for (const [slug, name] of Object.entries(MCP_NAME_BY_SLUG)) {
    assert.equal(SLUG_BY_MCP_NAME[name], slug, `逆映射 ${name} 应回到 ${slug}`);
  }
});

// 7) 反向 slug 不悬空：每个 MCP 名对应的计算器页都真实存在
test("每个 SLUG_BY_MCP_NAME 都解析到真实页面（无悬空链接）", () => {
  const pages = new Set(
    fs.readdirSync(PAGES).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3))
  );
  for (const [name, slug] of Object.entries(SLUG_BY_MCP_NAME)) {
    assert.ok(pages.has(slug), `MCP 工具「${name}」的计算器页 /${slug} 不存在`);
  }
});

// 8) mcpPageHref 行为：已知名返回 /slug，未知名/undefined 返回 null
test("mcpPageHref 已知名→/slug，未知名→null", () => {
  assert.equal(mcpPageHref("kelly"), "/kelly");
  assert.equal(mcpPageHref("atr_stop"), "/atr-stop");
  assert.equal(mcpPageHref("nonexistent-tool"), null);
  assert.equal(mcpPageHref(undefined), null);
});

// 9) /mcp 页已接入反向链接（计算器页 ↔ MCP 工具 双向闭环）
test("/mcp 页已接入反向计算器链接", () => {
  const src = fs.readFileSync(path.join(PAGES, "mcp.js"), "utf8");
  assert.ok(src.includes("mcpPageHref"), "mcp.js 应使用 mcpPageHref");
  assert.ok(src.includes('from "../lib/crossLinks.js"'), "mcp.js 应 import crossLinks");
});

// 10) 期权系三角互链（2026-12，§0{ddd}）：putseller ↔ csp-wheel ↔ options-payoff
//     三页互为 compare 兄弟、概念映射非空、且页面都渲染 <CrossLinks>。
//     这三页不在 MCP_NAME_BY_SLUG 里，上面第 2/3/4 条测试扫不到——本条单独锁死。
test("期权系三角：互链双向闭环 + 概念映射 + 页面渲染", () => {
  const trio = ["putseller", "csp-wheel", "options-payoff"];
  for (const slug of trio) {
    const c = crossLinksFor(slug);
    const siblings = c.compare.map((x) => x.slug);
    for (const other of trio.filter((s) => s !== slug)) {
      assert.ok(siblings.includes(other), `${slug} 的 compare 应含 ${other}（当前 ${siblings.join(",")}）`);
    }
    assert.ok(c.concepts.length > 0, `${slug} 应有相关概念映射`);
    const src = fs.readFileSync(path.join(PAGES, slug + ".js"), "utf8");
    assert.ok(
      src.includes(`<CrossLinks slug="${slug}" />`),
      `${slug} 页应渲染 <CrossLinks slug="${slug}" />`
    );
    assert.ok(
      src.includes('import CrossLinks from "../components/CrossLinks"'),
      `${slug} 页应 import CrossLinks`
    );
  }
  // 概念 id 必须真实存在于词典（防映射到拼错/已删概念）
  for (const id of ["ivrank", "breakeven", "probprofit"]) {
    assert.doesNotThrow(() => getGlossaryTerm(id), `词典概念 ${id} 应存在`);
  }
});

// 11) 技术面引擎概念（2026-12，§0{nnn}）：/support-resistance 精确概念映射——
//     摆动点→聚类→水平位→突破全链路四概念。CONCEPT_BY_TOOL 直接锁定（不依赖反向映射兜底），
//     crossLinksFor 联合解析后每个 id 都必须在词典可解析且双语完整。
test("support-resistance 概念映射：技术面 4 概念精确锁定 + 词典可解析", () => {
  const expected = ["swingPoint", "supportLevel", "resistanceLevel", "breakout"];
  assert.deepEqual(
    CONCEPT_BY_TOOL["support-resistance"],
    expected,
    "CONCEPT_BY_TOOL 精确映射应锁定 4 个技术面概念"
  );
  const c = crossLinksFor("support-resistance");
  const ids = c.concepts.map((x) => x.id);
  for (const id of expected) {
    assert.ok(ids.includes(id), `concepts 应含 ${id}（当前 ${ids.join(",")}）`);
    assert.doesNotThrow(() => getGlossaryTerm(id), `词典概念 ${id} 应存在`);
  }
  for (const x of c.concepts) {
    assert.ok(x.term && x.termEn, `${x.id} 概念缺双语标题`);
    assert.equal(x.href, "/glossary", `${x.id} 概念 href 应指向 /glossary`);
  }
});

// 12) 既有概念接线批（2026-12-07，§0{ooo}）：全站审计 43 工具页 concepts 空，其中
//     14 页词典已有对应概念但未接线（related 指向他页，反向映射够不着）。锁定
//     CONCEPT_BY_TOOL 批映射 + concepts 解析 + 页面 <CrossLinks> 接入
//     （drawdown/winrate 本轮补组件；其余 12 页历史已接入，测试 2 已覆盖其渲染）。
test("既有概念接线批：14 页概念映射锁定 + 页面接入", () => {
  const expected = {
    var: ["var", "cvar"],
    drawdown: ["maxdrawdown"],
    winrate: ["profitfactor"],
    "atr-stop": ["atr"],
    breakeven: ["breakeven"],
    "risk-ruin": ["ruin"],
    ytm: ["ytm"],
    loan: ["loan"],
    calmar: ["calmar"],
    sortino: ["sortino"],
    sharpe: ["sharpe"],
    "info-ratio": ["informationratio"],
    omega: ["omegaratio"],
    payoff: ["payoff"],
  };
  for (const [slug, ids] of Object.entries(expected)) {
    assert.deepEqual(CONCEPT_BY_TOOL[slug], ids, `${slug} 精确映射`);
    const got = crossLinksFor(slug).concepts.map((x) => x.id);
    for (const id of ids) {
      assert.ok(got.includes(id), `${slug} concepts 缺 ${id}（当前 ${got.join(",")}）`);
      assert.doesNotThrow(() => getGlossaryTerm(id), `词典概念 ${id} 应存在`);
    }
    const src = fs.readFileSync(path.join(PAGES, slug + ".js"), "utf8");
    assert.ok(src.includes(`<CrossLinks slug="${slug}" />`), `${slug} 页缺 <CrossLinks> 渲染`);
    assert.ok(
      src.includes('import CrossLinks from "../components/CrossLinks"'),
      `${slug} 页缺 CrossLinks import`
    );
  }
});

console.log(`✅ crossLinks 全部通过（${mappedSlugs.length} 个映射 slug）`);