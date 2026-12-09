// tests/complianceCopy.guard.test.mjs — 波十一 · 合规文案守卫（波十三 Phase D：规则抽至 lib/complianceRules.js）
//
// 背景：金融平台文案红线——不得暗示「零风险/保证收益/稳赚」等承诺（证券投顾合规 +
// 广告法）。波十一合规审计已将 6 个文件 10 处承诺话术改为诚实表述，本守卫锁死该结论。
//
// 波十三变更（Phase D「诚实契约页」，见 docs/FUTURE_DIRECTION.md §5）：
//   规则表与扫描逻辑抽到 lib/complianceRules.js 单一事实源——公开页 /contract 渲染
//   同一套禁则清单，守卫与页面共用同一次扫描实现（scanSourceLines），杜绝两份副本漂移。
//   规则文件自带「自我豁免」窄道：lib/complianceRules.js 内 COMPLIANCE-RULES-BEGIN/END
//   标记区内的禁词字面量是审查对象本身（meta 内容），不豁免标记区外、不豁免其他文件。
//   下方「自我豁免自检」三测双侧锁死该窄道。
//
// 启发式与局限（诚实声明，/contract 页面向用户同步自陈）：
//  - 行级文本扫描（非 AST 解析字符串字面量）；注释行（//、*、/* 开头）不渲染给
//    用户、不构成营销承诺，按行跳过（COMMENT_LINE）。
//  - 每条规则带 okIf 行级豁免合法金融术语：保本止损/break-even（止损策略名）、
//    无风险利率/risk-free rate/rf 标签（金融概念）；「零风险」用负向断言排除
//    「归零风险」（风险描述）。豁免绑定同行具体语境，不许整文件放行。
//  - 否定/疑问豁免：诚实 FAQ（「不能保证盈利」）与问句标题不是承诺。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  COMPLIANCE_RULES,
  NEGATION,
  COMMENT_LINE,
  isExempt,
  scanSourceLines,
  REGION_BEGIN,
  REGION_END,
  RULES_FILE,
} from "../lib/complianceRules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const SCAN_DIRS = ["pages", "components", "lib", "contexts"];

function walk(dir, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else if (name.endsWith(".js") || name.endsWith(".jsx")) acc.push(p);
  }
  return acc;
}

test("合规文案：全站无承诺型营销话术（零风险/保证收益/risk-free 承诺等）", () => {
  const violations = [];
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      const rel = path.relative(ROOT, file);
      violations.push(...scanSourceLines(fs.readFileSync(file, "utf8").split("\n"), rel));
    }
  }
  assert.deepEqual(
    violations,
    [],
    "发现承诺型营销话术（金融合规红线），请改为诚实表述：\n" + violations.join("\n"),
  );
});

test("合规文案：豁免规则自检（诚实 FAQ 不误伤、合法术语不漏拦、承诺话术必命中）", () => {
  // 否定豁免：signals.js 式诚实 FAQ
  assert.equal(isExempt("不能。任何系统都不能保证盈利。", 8, 12), true, "否定语境应豁免");
  // 问句豁免
  assert.equal(isExempt("信号能保证盈利吗？", 2, 6), true, "问句应豁免");
  // 承诺话术无豁免语境
  assert.equal(isExempt("零风险模拟盘，全链路演练", 0, 3), false, "承诺语境不应豁免");
  // 「归零风险」术语豁免（黑名单逆序断言）
  assert.equal(/(?<!归)零风险/.test("忽略波动路径与中途归零风险"), false, "「归零风险」不应命中");
  assert.equal(/(?<!归)零风险/.test("零风险练习"), true, "「零风险」应命中");
  // 「保证金」不误伤「保本」规则
  assert.equal(/保本(?!金)/.test("保证金融资"), false, "「保证金」不应命中");
  // break-even 合法术语豁免（trailing-stop 页机制描述）
  const be = COMPLIANCE_RULES.find((r) => r.why.startsWith("「保本」"));
  assert.equal(be.okIf.test("移动止损 / 保本止损计算器"), true, "保本止损应豁免");
  assert.equal(be.okIf.test("达到触发 R 时移成本保本"), true, "移成本保本应豁免");
  assert.equal(be.okIf.test("longBreakeven: \"多头 1R 保本\""), true, "breakeven 预设应豁免");
  assert.equal(be.okIf.test("零风险练习"), false, "无关行不应豁免保本规则");
  // risk-free 合法术语豁免（rf 公式/标签）
  const rf = COMPLIANCE_RULES.find((r) => r.why.startsWith("risk-free"));
  assert.equal(rf.okIf.test("Sharpe = (annualized return − risk-free) ÷ volatility"), true, "公式语境应豁免");
  assert.equal(rf.okIf.test("rf: \"Risk-free %\""), true, "rf 标签应豁免");
  assert.equal(rf.okIf.test("Net Calmar (ex-risk-free)"), true, "ex-risk-free 应豁免");
  assert.equal(rf.okIf.test("Risk-free full-cycle simulation"), false, "营销承诺不应豁免");
  // 无风险合法术语豁免
  const wr = COMPLIANCE_RULES.find((r) => r.why.startsWith("「无风险」"));
  assert.equal(wr.okIf.test("无风险利率 {v}%"), true, "无风险利率应豁免");
  assert.equal(wr.okIf.test("(年化收益 − 无风险) ÷ 年化波动率"), true, "公式语境应豁免");
  assert.equal(wr.okIf.test("这是你的无风险练习场"), false, "营销承诺不应豁免");
  // 注释行跳过标记
  assert.equal(COMMENT_LINE.test("// lib/x.js — 保本止损"), true, "// 注释应跳过");
  assert.equal(COMMENT_LINE.test("   * 续行注释"), true, "块注释续行应跳过");
  assert.equal(COMMENT_LINE.test("  title: \"零风险\""), false, "代码行不应跳过");
});

// —— 波十三 Phase D：规则文件自我豁免窄道的双侧自检（豁免不许扩大）——

test("自我豁免自检 A：规则文件标记区内（禁词字面量=审查对象）不扫出", () => {
  const lines = [
    "// COMPLIANCE-RULES-BEGIN（规则定义区）",
    "export const T = [{ re: /(?<!归)零风险/ }, { re: /保本(?!金)/ }, { re: /zero[\\s-]?risk/i }];",
    "// COMPLIANCE-RULES-END",
  ];
  assert.deepEqual(scanSourceLines(lines, RULES_FILE), [], "标记区内定义应豁免");
  // 标记正则本身可用（防标记漂移）
  assert.ok(REGION_BEGIN.test("// COMPLIANCE-RULES-BEGIN"));
  assert.ok(REGION_END.test("// COMPLIANCE-RULES-END"));
});

test("自我豁免自检 B：豁免只限规则文件——其他文件写同样标记+禁词照样抓", () => {
  const lines = [
    "// COMPLIANCE-RULES-BEGIN",
    "export const PROMISE = \"保本保息，零风险\"; // 伪装成规则文件的营销页",
    "// COMPLIANCE-RULES-END",
  ];
  const violations = scanSourceLines(lines, "pages/sneaky.js");
  assert.ok(violations.length >= 1, "其他文件的标记区不豁免");
});

test("自我豁免自检 C：规则文件标记区【外】的代码行照常扫描", () => {
  const lines = [
    "// COMPLIANCE-RULES-BEGIN",
    "export const T = [{ re: /零风险/ }];",
    "// COMPLIANCE-RULES-END",
    "export const PROMISE = \"保证收益，稳赚不赔\"; // 标记区外，必须被抓",
  ];
  const violations = scanSourceLines(lines, RULES_FILE);
  // 单行可命中多条规则（稳赚 + 保证收益 → 2 条，按规则表顺序）；标记区内第 2 行的 /零风险/ 不命中。
  assert.equal(violations.length, 2, "标记区外违规必须抓（且逐规则计数）");
  assert.match(violations[0], /:4 \[中文承诺\/暴富话术\]/, "第一条应定位到第 4 行·暴富话术规则");
  assert.match(violations[1], /:4 \[保证收益类承诺\]/, "第二条应定位到第 4 行·保证收益规则");
});

test("单一事实源：守卫测试不自带规则表，页面与守卫 import 同一份 lib/complianceRules.js", () => {
  // 守卫测试文件不得再定义本地规则表（防两份副本漂移）。
  const self = fs.readFileSync(path.join(__dirname, "complianceCopy.guard.test.mjs"), "utf8");
  assert.doesNotMatch(self, /const\s+RULES\s*=/, "守卫测试不得再定义本地 RULES 表");
  assert.match(self, /from\s+"\.\.\/lib\/complianceRules\.js"/, "守卫测试必须 import 单一事实源");
  // lib 文件确实定义了规则表，且每条规则字段齐全（/contract 页渲染依赖 banned/honest 等）。
  assert.ok(COMPLIANCE_RULES.length >= 7, `规则表过小（${COMPLIANCE_RULES.length}），疑似被删`);
  assert.ok(
    COMPLIANCE_RULES.every(
      (r) => r.id && r.re && r.why && r.whyEn && r.banned && r.bannedEn && r.honest && r.honestEn,
    ),
    "每条规则必须有 id/re/why/whyEn/banned/bannedEn/honest/honestEn（页面渲染依赖后六者）",
  );
  // 规则文件本身必须能被同一扫描器扫过且零违规（首尾一致：定义处也守规矩）。
  const libSrc = fs.readFileSync(path.join(ROOT, RULES_FILE), "utf8").split("\n");
  assert.deepEqual(scanSourceLines(libSrc, RULES_FILE), [], "规则文件自身（标记区外）不得有违规");
});

test("NEGATION 导出可用（契约不变量：诚实 FAQ 豁免语义未变）", () => {
  assert.ok(NEGATION.test("不能保证"));
  assert.ok(NEGATION.test("cannot guarantee"));
  assert.ok(!NEGATION.test("保证收益"));
});