// tests/complianceCopy.guard.test.mjs — 波十一 · 合规文案守卫（防「承诺型」营销话术回归）
//
// 背景：金融平台文案红线——不得暗示「零风险/保证收益/稳赚」等承诺（证券投顾合规 +
// 广告法）。波十一合规审计已将 6 个文件 10 处「零风险/risk-free/1R保本」改为诚实表述
// （虚拟资金/机制描述），本守卫锁死该结论：pages/components/lib/contexts 任何
// 新增文案再出现承诺型话术即 fail。
//
// 启发式与局限（诚实声明）：
//  - 行级文本扫描（非 AST 解析字符串字面量）；注释行（//、*、/* 开头）不渲染给
//    用户、不构成营销承诺，按行跳过（COMMENT_LINE）。
//  - 每条规则带 okIf 行级豁免合法金融术语：保本止损/break-even（止损策略名）、
//    无风险利率/risk-free rate/rf 标签（金融概念）；「零风险」用负向断言排除
//    「归零风险」（风险描述）。豁免绑定同行具体语境，不许整文件放行——
//    自检用例锁死每条 okIf 的两侧边界（合法术语必过、承诺话术必拦）。
//  - 否定/疑问豁免：signals.js 诚实 FAQ「信号能保证盈利吗？→ 不能」是否定语境，
//    上下文含否定词（不能/无法/不保证/no/cannot/never）或问句标记（吗/？）时跳过。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

// 承诺型话术规则表。每条 = { re: 黑名单正则, why: 说明, okIf?: 行级合法术语豁免 }。
// okIf 命中整行时该条规则跳过——用于精确豁免合法金融术语（break-even 保本止损、
// risk-free rate 公式、rf 标签、无风险利率等），而非一刀切放行。
// 注意：/零风险/ 用否定逆序断言排除「归零风险」（风险描述，非承诺）。
const RULES = [
  { re: /(?<!归)零风险/, why: "「零风险」承诺（排除「归零风险」风险描述）" },
  { re: /zero[\s-]?risk/i, why: "zero-risk 承诺" },
  { re: /稳赚|包赚|稳赢|躺赚|躺着赚|暴富|一夜暴富|轻松赚/, why: "中文承诺/暴富话术" },
  { re: /保本保息|保证收益|保证盈利|guaranteed\s+(profit|return|gain|income)/i, why: "保证收益类承诺" },
  {
    re: /保本(?!金)/, // 排除「保证金」合法术语
    why: "「保本」承诺（营销语境）",
    // 合法术语豁免：保本止损/保本点/保本价（break-even 标准术语）、移成本/触发
    // （trailing-stop 机制描述）、移动止损语境、英文 break-even/breakeven。
    okIf: /保本止损|保本点|保本价|移成本|触发|移动止损|break-?even|breakeven/i,
  },
  {
    re: /risk[\s-]?free/i,
    why: "risk-free 营销承诺（非利率术语）",
    // 合法术语豁免：risk-free rate/return/adjusted/target、ex-risk-free、
    // 公式语境（− risk-free）、rf 标签（portfolio/risk 页的无风险利率输入）。
    okIf: /ex-risk-free|[−–-]\s*risk-free|\brf\s*:|risk[\s-]?free[\s-]*(rate|return|adjusted|target)/i,
  },
  {
    re: /无风险/,
    why: "「无风险」承诺（非利率术语）",
    // 合法术语豁免：无风险利率/收益/点（rf）、扣无风险、公式语境（− 无风险）。
    okIf: /无风险利率|无风险收益|无风险点|扣无风险|[−–-]\s*无风险/,
  },
];

// 否定/疑问豁免：诚实 FAQ（「不能保证盈利」）与问句标题不是承诺。
const NEGATION = /不能|不会|无法|不保证|并非|没有任何|无系统|no\s+system|cannot|can'?t|never|does\s+not|不要相信|切勿|不构成/i;

function isExempt(line, matchStart, matchEnd) {
  // 取匹配点 ±80 字符上下文
  const ctx = line.slice(Math.max(0, matchStart - 80), matchEnd + 80);
  if (NEGATION.test(ctx)) return true;
  // 问句：含「吗」或以 ？/? 收尾的字符串字面量（FAQ 标题）
  if (/吗[？?]?/.test(ctx) || /[？?]["'`\s,，)）]/.test(ctx)) return true;
  return false;
}

// 注释行不渲染、不构成营销承诺，跳过（行级 //、*、/* 开头；块注释中间行以 * 开头）。
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/;

test("合规文案：全站无承诺型营销话术（零风险/保证收益/risk-free 承诺等）", () => {
  const violations = [];
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      const rel = path.relative(ROOT, file);
      lines.forEach((line, i) => {
        if (COMMENT_LINE.test(line)) return;
        for (const { re, why, okIf } of RULES) {
          if (okIf && okIf.test(line)) continue; // 行级合法术语豁免
          const m = re.exec(line);
          if (!m) continue;
          if (isExempt(line, m.index, m.index + m[0].length)) continue; // 否定/疑问豁免
          violations.push(`${rel}:${i + 1} [${why}] ${line.trim().slice(0, 90)}`);
        }
      });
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
  const be = RULES.find((r) => r.why.startsWith("「保本」"));
  assert.equal(be.okIf.test("移动止损 / 保本止损计算器"), true, "保本止损应豁免");
  assert.equal(be.okIf.test("达到触发 R 时移成本保本"), true, "移成本保本应豁免");
  assert.equal(be.okIf.test("longBreakeven: \"多头 1R 保本\""), true, "breakeven 预设应豁免");
  assert.equal(be.okIf.test("零风险练习"), false, "无关行不应豁免保本规则");
  // risk-free 合法术语豁免（rf 公式/标签）
  const rf = RULES.find((r) => r.why.startsWith("risk-free"));
  assert.equal(rf.okIf.test("Sharpe = (annualized return − risk-free) ÷ volatility"), true, "公式语境应豁免");
  assert.equal(rf.okIf.test("rf: \"Risk-free %\""), true, "rf 标签应豁免");
  assert.equal(rf.okIf.test("Net Calmar (ex-risk-free)"), true, "ex-risk-free 应豁免");
  assert.equal(rf.okIf.test("Risk-free full-cycle simulation"), false, "营销承诺不应豁免");
  // 无风险合法术语豁免
  const wr = RULES.find((r) => r.why.startsWith("「无风险」"));
  assert.equal(wr.okIf.test("无风险利率 {v}%"), true, "无风险利率应豁免");
  assert.equal(wr.okIf.test("(年化收益 − 无风险) ÷ 年化波动率"), true, "公式语境应豁免");
  assert.equal(wr.okIf.test("这是你的无风险练习场"), false, "营销承诺不应豁免");
  // 注释行跳过标记
  assert.equal(COMMENT_LINE.test("// lib/x.js — 保本止损"), true, "// 注释应跳过");
  assert.equal(COMMENT_LINE.test("   * 续行注释"), true, "块注释续行应跳过");
  assert.equal(COMMENT_LINE.test("  title: \"零风险\""), false, "代码行不应跳过");
});