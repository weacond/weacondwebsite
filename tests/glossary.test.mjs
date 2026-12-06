// tests/glossary.test.mjs — lib/glossary.js 单元测试
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GLOSSARY,
  GLOSSARY_CATEGORIES,
  groupedGlossary,
  allRelatedHrefs,
  getGlossaryTerm,
} from "../lib/glossary.js";

test("每条概念字段完整，category 合法，related 为合法 href 或 null", () => {
  for (const t of GLOSSARY) {
    assert.ok(t.id && t.term && t.termEn, `${t.id} has terms`);
    assert.ok(t.def && t.defEn, `${t.id} has defs`);
    assert.ok(GLOSSARY_CATEGORIES[t.category], `${t.id} category valid`);
    assert.ok(t.related === null || (typeof t.related === "string" && t.related.startsWith("/")), `${t.id} related`);
  }
});

test("id 唯一；分组覆盖全部概念且按 order 排序", () => {
  const ids = GLOSSARY.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  const groups = groupedGlossary();
  const total = groups.reduce((s, g) => s + g.terms.length, 0);
  assert.equal(total, GLOSSARY.length);
  const orders = groups.map((g) => GLOSSARY_CATEGORIES[g.category].order);
  for (let i = 1; i < orders.length; i++) assert.ok(orders[i] > orders[i - 1]);
  for (const g of groups) assert.ok(g.terms.length > 0);
});

test("相关 href 均指向已知工具页", () => {
  const known = ["/risk", "/performance", "/correlation", "/portfolio", "/montecarlo", "/options", "/position-size", "/r-multiple", "/leverage", "/compound", "/backtest", "/stresstest", "/atr-stop", "/excursion", "/breakeven", "/risk-ruin", "/real-return", "/fair-value", "/levered-etf", "/rebalance", "/tax-loss", "/fx-pip", "/bond", "/tax-drag", "/margin", "/expectancy", "/options-payoff", "/ytm", "/loan", "/fx-cross", "/drip", "/staking", "/portfolio-beta", "/annuity", "/goal-solver", "/drawdown-sizing", "/r-position", "/real-after-tax", "/prob-return", "/fib-time", "/kelly", "/npv", "/risk-budget", "/trailing-stop", "/take-profit", "/lot-size", "/slippage", "/inflation-goal", "/ear", "/continuous", "/fire", "/funding", "/interest-parity", "/twrr", "/dcf", "/dca", "/purchasing-power", "/real-estate", "/support-resistance", "/rsi", "/macd", "/stochastic", "/adx", "/cci", "/williams", "/supertrend", "/aroon"];
  for (const h of allRelatedHrefs()) {
    assert.ok(known.includes(h), `unknown href ${h}`);
  }
  assert.ok(allRelatedHrefs().length > 0);
});

test("getGlossaryTerm: 已知返回、未知抛错", () => {
  assert.equal(getGlossaryTerm("sharpe").related, "/risk");
  assert.throws(() => getGlossaryTerm("nope"), /Unknown/);
});

test("覆盖 6 个类别", () => {
  const cats = new Set(GLOSSARY.map((t) => t.category));
  for (const c of ["risk", "returns", "portfolio", "options", "position", "technical"]) assert.ok(cats.has(c), `category ${c} present`);
});

// ── 新计算器接入守卫（防回退）──────────────────────────────────────────────
test("4 个新计算器概念已入词典（dcf/dca/purchasingPower/realEstate）", () => {
  const ids = new Set(GLOSSARY.map((t) => t.id));
  for (const id of ["dcf", "dca", "purchasingPower", "realEstate"]) {
    assert.ok(ids.has(id), `glossary 缺少概念: ${id}`);
  }
});

// ── 技术面引擎接入守卫（§0{nnn}，防回退）───────────────────────────────────
test("技术面 4 概念已入词典（swingPoint/supportLevel/resistanceLevel/breakout）", () => {
  for (const id of ["swingPoint", "supportLevel", "resistanceLevel", "breakout"]) {
    const t = getGlossaryTerm(id); // 未知 id 抛错即失败
    assert.equal(t.category, "technical", `${id} category 应为 technical`);
    assert.equal(t.related, "/support-resistance", `${id} related 应指向技术面引擎工具页`);
    assert.ok(t.term && t.termEn && t.def && t.defEn, `${id} 双语字段完整`);
  }
  assert.ok(GLOSSARY_CATEGORIES.technical, "technical 类别已注册（双语 label）");
});

// ── 动量指标批守卫（§0{qqq}，防回退）────────────────────────────────────────
// 8 大指标计算器页（rsi/macd/stochastic/adx/cci/williams/supertrend/aroon）
// 每页一个核心概念入词典；定义中的引擎常量（14/70/30、12/26/9、80/20、25/50、
// 0.015、±100/[−100,0]、3×ATR10、Up−Down）是词条与引擎的对齐契约，抽查锁定。
test("动量指标 8 概念已入词典且 related 指向各自计算器页", () => {
  const expect = {
    rsi: "/rsi",
    macd: "/macd",
    stochastic: "/stochastic",
    adx: "/adx",
    cci: "/cci",
    williamsR: "/williams",
    supertrend: "/supertrend",
    aroon: "/aroon",
  };
  for (const [id, href] of Object.entries(expect)) {
    const t = getGlossaryTerm(id);
    assert.equal(t.category, "technical", `${id} category 应为 technical`);
    assert.equal(t.related, href, `${id} related 应指向 ${href}`);
    assert.ok(t.term && t.termEn && t.def && t.defEn, `${id} 双语字段完整`);
  }
  // 引擎常量对齐契约抽查（定义文本必须含这些数字/公式片段）
  assert.ok(getGlossaryTerm("rsi").def.includes("14"), "rsi 定义含默认周期 14");
  assert.ok(getGlossaryTerm("macd").def.includes("12") && getGlossaryTerm("macd").def.includes("26"), "macd 定义含 12/26");
  assert.ok(getGlossaryTerm("adx").def.includes("25"), "adx 定义含趋势阈值 25");
  assert.ok(getGlossaryTerm("cci").def.includes("0.015"), "cci 定义含 0.015 常数");
  assert.ok(getGlossaryTerm("williamsR").def.includes("−100"), "williamsR 定义含 −100 值域");
});
