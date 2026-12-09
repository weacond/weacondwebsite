// tests/llmsTxt.guard.test.mjs — AI 代理入口守卫（波十三·市场调研落地项）
//
// 背景：2026-12 市场调研（docs/MARKET_RESEARCH_2026-12.md）发现分发主战场正从
// 谷歌搜索移向 AI 代理引用（MCP 工具一年 5k→177k；Yahoo Finance AI 引用流量单月
// 翻倍）。public/llms.txt 是站点给 AI 代理的自述入口，必须满足：
//   ① 存在且指向真实页面（链接漂移 = AI 代理拿到死链，信任损耗）。
//   ② 信任页（/verify /contract）与机器接口（/api/mcp）在场——定位的机器可读面。
//   ③ robots.txt 对 /api/mcp 开例外（否则代理按 Disallow 跳过 MCP 端点）。
//   ④ 文案诚实底线：llms.txt 同样不得出现承诺型禁语（complianceCopy 同源规则）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMPLIANCE_RULES } from "../lib/complianceRules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("llms.txt 存在且关键入口在场（信任页 + 机器接口）", () => {
  const txt = read("public/llms.txt");
  for (const must of ["/verify", "/contract", "/api/mcp", "/putseller", "/sitemap.xml"]) {
    assert.ok(txt.includes(must), `llms.txt 缺少关键入口 ${must}`);
  }
  assert.match(txt, /dataMode|三态/, "llms.txt 必须自陈数据三态标注约定");
});

test("llms.txt 站内链接全部指向真实页面（防死链）", () => {
  const txt = read("public/llms.txt");
  const links = [...txt.matchAll(/\((https:\/\/weacond\.com(\/[^)\s]*)?)\)/g)].map((m) => m[2] || "/");
  assert.ok(links.length >= 15, `链接数异常少（${links.length}），解析可能失效`);
  for (const p of new Set(links)) {
    if (p.startsWith("/api/") || p === "/sitemap.xml") continue; // API/动态路由不在 pages/
    const rel = p === "/" ? "pages/index.js" : `pages${p}.js`; // 首页特例
    const file = path.join(ROOT, rel);
    assert.ok(fs.existsSync(file), `llms.txt 死链：${p}（${rel} 不存在）`);
  }
});

test("robots.txt 对 /api/mcp 开例外（Allow 在 Disallow 之后生效）", () => {
  const robots = read("public/robots.txt");
  assert.ok(robots.includes("Allow: /api/mcp"), "robots.txt 必须 Allow /api/mcp");
  // 例外必须在 Disallow: /api/ 之后（同文件内后规则优先的解析器行为）
  assert.ok(robots.indexOf("Allow: /api/mcp") > robots.indexOf("Disallow: /api/"),
    "Allow: /api/mcp 必须写在 Disallow: /api/ 之后");
  assert.ok(robots.includes("Disallow: /api/"), "不得放开整个 /api/（仅 MCP 端点例外）");
});

test("llms.txt 文案过禁语审查（与 /contract 规则表同源）", () => {
  const txt = read("public/llms.txt").toLowerCase();
  // 全站禁语字面量不得作为卖点出现（豁免机制同 complianceCopy：此处全文无豁免语境，
  // llms.txt 是短文档，直接全量扫描——出现即违规，简单可靠）
  for (const r of COMPLIANCE_RULES) {
    for (const phrase of [r.banned.toLowerCase(), r.bannedEn.toLowerCase()]) {
      assert.ok(!txt.includes(phrase),
        `llms.txt 含禁语「${phrase}」——AI 入口文案同样受诚实契约约束`);
    }
  }
});