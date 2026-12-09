// tests/contractPage.guard.test.mjs — 波十三 Phase D · 诚实契约页守卫
//
// 为什么有牙：/contract 页的存在意义是「页面说的 = 机器查的」。若页面自带一份手抄
// 规则清单，日后 lib/complianceRules.js 增删规则时页面不会跟着变——公开承诺与实际
// 审查脱节，正是本页要消灭的漂移。本守卫锁三件事：
//   ① 单一事实源：页面必须 import lib/complianceRules 并用 COMPLIANCE_RULES.map 渲染，
//      不得自带规则数组（源码层锁死）。
//   ② 全量渲染：lib 里每条规则（含新增）都出现在页面渲染路径上（map 全表渲染，
//      无 filter/slice 截断——源码层断言无 .filter(/.slice( 作用于规则表）。
//   ③ 注册与链接真实：/contract 在 CORE_ROUTES（sitemap 同源）+ public/sitemap.xml
//      已再生成 + Footer 有入口链接 + 页面内链（/terms /privacy /verify）指向真实页面
//      + 信任页反向链接闭环（verify pill / terms 合规章节 / privacy 相关行 → /contract）。
// 半径=pages/contract.js + lib/complianceRules.js + lib/sitemap.js + components/Footer.js
// + public/sitemap.xml；源码层子串断言，抗格式漂移、不触网。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMPLIANCE_RULES, RULES_FILE } from "../lib/complianceRules.js";
import { CORE_ROUTES } from "../lib/sitemap.js";
import { TERMS_SECTIONS } from "../lib/legalContent.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("单一事实源：/contract 页 import lib/complianceRules 并 map 渲染，不自带规则表", () => {
  const src = read("pages/contract.js");
  assert.match(src, /import\s+\{\s*COMPLIANCE_RULES\s*\}\s+from\s+"\.\.\/lib\/complianceRules"/,
    "页面必须从单一事实源 import 规则表");
  assert.match(src, /COMPLIANCE_RULES\.map\(/, "页面必须 map 全量渲染规则表");
  // 不得自带第二份规则数组（banned/honest 字段手抄 = 漂移温床）
  assert.doesNotMatch(src, /banned\s*:\s*["'`]/, "页面不得手抄 banned 字段（规则表唯一事实源）");
  assert.doesNotMatch(src, /honest\s*:\s*["'`]/, "页面不得手抄 honest 字段");
  // 渲染依赖的字段访问必须存在于 lib 规则上（防页面引用已改名/删除的字段）
  for (const field of ["r.id", "r.banned", "r.bannedEn", "r.why", "r.whyEn", "r.honest", "r.honestEn"]) {
    assert.ok(src.includes(field), `页面渲染缺少字段访问 ${field}`);
  }
});

test("全量渲染：规则表无截断（filter/slice 不得作用于 COMPLIANCE_RULES）", () => {
  const src = read("pages/contract.js");
  assert.doesNotMatch(src, /COMPLIANCE_RULES\.(filter|slice|splice|sort)\(/,
    "规则表渲染不得截断/重排——公开清单必须与审查器全量一致");
  // lib 规则表本身健康（>=7 条、字段齐全，与 complianceCopy 守卫同源断言）
  assert.ok(COMPLIANCE_RULES.length >= 7);
  assert.ok(COMPLIANCE_RULES.every((r) => r.id && r.banned && r.bannedEn && r.honest && r.honestEn));
  // 规则文件路径常量与实际文件一致（防 RULES_FILE 漂移）
  assert.ok(fs.existsSync(path.join(ROOT, RULES_FILE)), `规则文件缺失：${RULES_FILE}`);
});

test("注册与链接：CORE_ROUTES + sitemap.xml + Footer 入口 + 页面内链真实", () => {
  // ① sitemap 单一事实源已注册 /contract
  assert.ok(
    CORE_ROUTES.some((r) => r.path === "/contract"),
    "/contract 必须在 CORE_ROUTES（sitemap/api 同源）",
  );
  // ② 静态 sitemap.xml 已再生成（构建期钩子产物含新路由）
  const xml = read("public/sitemap.xml");
  assert.match(xml, /\/contract<\/loc>/, "public/sitemap.xml 必须含 /contract（跑 npm run generate:sitemap）");
  // ③ Footer 有入口（页脚 = 全站法律列唯一入口）
  const footer = read("components/Footer.js");
  assert.match(footer, /href="\/contract"/, "Footer 必须有 /contract 链接");
  assert.match(footer, /contract:\s*"诚实契约"/, "Footer zh 文案缺失");
  assert.match(footer, /contract:\s*"Honesty Contract"/, "Footer en 文案缺失");
  // ④ 页面内链指向真实页面文件
  const src = read("pages/contract.js");
  for (const href of ["/terms", "/privacy", "/verify"]) {
    assert.ok(src.includes(`href="${href}"`), `页面内链 ${href} 缺失`);
    const pageFile = path.join(ROOT, `pages${href}.js`);
    assert.ok(fs.existsSync(pageFile) || fs.existsSync(`${pageFile}.js`), `内链目标缺失：${href}`);
  }
  // ⑤ 页面结构件齐全（h1/SeoHead/FaqLd/面包屑/双语）
  assert.match(src, /<h1/, "页面必须有 h1");
  assert.match(src, /<SeoHead title=\{L\.title\} description=\{L\.description\} path="\/contract"/,
    "SeoHead 必须传 title/description/path（seoHeadProps 守卫同源）");
  assert.match(src, /<FaqLd questions=\{L\.faqs\}/, "FAQ JSON-LD 必须与可见 FAQ 同源");
  assert.match(src, /breadcrumbLd\(/, "必须有面包屑结构化数据");
  assert.match(src, /const zh = \{/, "必须有 zh 文案块");
  assert.match(src, /const en = \{/, "必须有 en 文案块");
  // ⑥ 反向链接闭环（波十三加固）：/contract 的外链（terms/privacy/verify）必须有来路，
  //    否则信任页构成单向链。锁三处来路 + verify 双语字典键对称。
  const verifySrc = read("pages/verify.js");
  assert.match(verifySrc, /href="\/contract"/, "verify.js 必须有 /contract 反向链接");
  assert.match(verifySrc, /linkContract:\s*"诚实契约"/, "verify.js zh 字典缺 linkContract");
  assert.match(verifySrc, /linkContract:\s*"Honesty Contract"/, "verify.js en 字典缺 linkContract");
  const compliance = TERMS_SECTIONS.find((s) => s.id === "compliance");
  assert.ok(compliance && compliance.link && compliance.link.href === "/contract",
    "terms 合规章节必须数据驱动地链向 /contract（由 terms.js 渲染 s.link）");
  const privacySrc = read("pages/privacy.js");
  assert.match(privacySrc, /href="\/contract"/, "privacy.js 必须有 /contract 互链");
  assert.match(privacySrc, /href="\/terms"/, "privacy.js 相关行须同时链向 /terms");
});

test("诚实边界自陈：页面必须公开机器审查的局限（不许只说好话）", () => {
  const src = read("pages/contract.js");
  // 局限自陈四要点：行级启发式可绕过 / 术语豁免 / 否定问句豁免 / 审查半径之外
  assert.match(src, /机器审查的局限|what machine review cannot do/i, "必须有局限章节标题");
  assert.match(src, /行级文本扫描|Line-level text scanning/, "必须自陈行级启发式局限");
  assert.match(src, /豁免/, "必须自陈豁免机制");
  assert.match(src, /不在本审查半径内|outside this review radius/, "必须自陈审查半径之外的部分");
});