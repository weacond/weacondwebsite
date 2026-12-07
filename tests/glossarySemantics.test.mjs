// tests/glossarySemantics.test.mjs — 概念语义守卫（§0{dddd} + §0{eeee} 语义抽检回收）
// 2026-12-07 完成 docs/reviews/glossary-semantic-checklist.md 的 17 条语义抽检
// （逐条对照 lib/ 引擎实现 + 教科书口径），其中 4 条「需修改」已在 lib/glossary.js
// 修复；§0{eeee} 以同法扩展复核其余 88 词条，再修 7 条（ytm/omegaratio/ivrank/
// dca/twrr/realEstate/realAfterTax）。本文件把「修复后的事实要点」固化为回归守卫：
// 防止后续改写把已核实的事实改回去（漏掉 Woodie 变体、把对冲有效性方向写反、
// 虚构引擎不具备的按日折现、把 YTM 写成「价格=面值」等）。
// 形式质量（长度/唯一性/占位符/中位数）见 glossaryQuality.test.mjs，两者互补。
import { test } from "node:test";
import assert from "node:assert/strict";
import { GLOSSARY } from "../lib/glossary.js";

const byId = Object.fromEntries(GLOSSARY.map((g) => [g.id, g]));

// 事实断言表：must = zh/en 各自必须包含的要点（对照引擎核实过）；
// mustNot = 已修正的旧错误措辞，不得回潮。null = 该语言侧不适用。
const FACTS = [
  {
    id: "pivotPoints",
    why: "lib/pivots.js 支持 classic/woodie/camarilla/fibonacci 四套（原定义漏 Woodie，已修）",
    must: [["伍迪", "Woodie"], ["四种", "Four"]],
    mustNot: [["三种算法", "Three classic variants"]],
  },
  {
    id: "xirr",
    why: "lib/xirr.js 为等间隔期现金流 IRR + 按期数年化，无按日期折现（原定义误标引擎口径，已修）",
    must: [["等间隔", "equal-interval"]],
    mustNot: [["按实际日期天数折现。引擎", "XIRR discounts by actual day counts. The engine"]],
  },
  {
    id: "hedgeRatio",
    why: "残余方差 σ_a²(1−ρ²)：|ρ|→1 对冲才彻底（原定义方向写反「相关性越低越有效」，已修）",
    must: [["越接近 1", "the closer |ρ| to 1"], ["对冲无效", "hedging does nothing"]],
    mustNot: [["相关性越低对冲越有效", "the lower the correlation, the better the hedge"]],
  },
  {
    id: "smallCapValue",
    why: "lib/smallCapValue.js 第三类调整为数据质量闸门+缺 PE 小额折扣；尾部风险仅 fatTailWarning 披露（原定义误写「尾部风险折扣」，已修）",
    must: [["数据质量闸门", "data-quality gate"], ["肥尾警示", "fat-tail warning"]],
    mustNot: [["尾部风险折扣", "thin coverage, and tail risk"]],
  },
  // ── §0{eeee} 扩展批：其余 88 词条复核中修复的 7 条 ──
  {
    id: "ytm",
    why: "lib/ytm.js 二分求「各期现金流现值=当前价格」的折现率（原定义误写「价格=面值」，已修）",
    must: [["当前价格", "current price"], ["现值", "PV of all cash flows"]],
    mustNot: [["使债券价格=面值", "making bond price = face value"]],
  },
  {
    id: "omegaratio",
    why: "lib/omega.js Omega=Σ(r>τ)/|Σ(r<τ)| 为累计上/下行幅度之比（原定义误写「概率质量」，已修）",
    must: [["累计上行", "Cumulative gains"], ["阈值", "threshold"]],
    mustNot: [["概率质量", "probability mass"]],
  },
  {
    id: "ivrank",
    why: "lib/options.js ivRank=历史区间 [min,max] 位置×100（原定义误写「百分位」；IV Percentile 是另一函数 ivPercentile，已修）",
    must: [["区间", "range"], ["中性 50", "neutral 50"]],
    mustNot: [["的百分位", "Percentile of current"]],
  },
  {
    id: "dca",
    why: "lib/dca.js annuityFv 为普通年金·期末贡献（原 en 误写 annuity-due 期初年金，已修）",
    must: [["普通年金", "ordinary-annuity"], ["期末贡献", "end-of-period contributions"]],
    mustNot: [[null, "annuity-due"]],
  },
  {
    id: "twrr",
    why: "lib/twrr.js 年化几何指数=每年期数/期数（原定义指数记法含糊/错误，已修）",
    must: [["每年期数/期数", "periodsPerYear/nPeriods"]],
    mustNot: [["^(年/期)", "^(periods/yr)"]],
  },
  {
    id: "realEstate",
    why: "lib/realEstate.js NOI=毛租金−运营费用，空置含在运营费用内、引擎无独立空置项（原定义虚构独立空置扣减，已修）",
    must: [["NOI=毛租金−运营费用", "NOI = gross rent − opex"]],
    mustNot: [["租金−空置−运营", "rent − vacancy − opex"]],
  },
  {
    id: "realAfterTax",
    why: "lib/realAfterTax.js 税后实际年化 = nominal×(1−tax)−inflation 为线性近似（原定义未标注近似口径，已对齐引擎披露）",
    must: [["线性近似", "linear approximation"]],
    mustNot: [],
  },
];

for (const f of FACTS) {
  test(`语义守卫：${f.id} — ${f.why}`, () => {
    const g = byId[f.id];
    assert.ok(g, `glossary 缺少词条 ${f.id}`);
    for (const [zh, en] of f.must) {
      if (zh != null) assert.ok(g.def.includes(zh), `${f.id} zh 定义缺要点「${zh}」`);
      if (en != null) assert.ok(g.defEn.includes(en), `${f.id} en 定义缺要点 "${en}"`);
    }
    for (const [zh, en] of f.mustNot) {
      if (zh != null) assert.ok(!g.def.includes(zh), `${f.id} zh 定义回潮旧错误措辞「${zh}」`);
      if (en != null) assert.ok(!g.defEn.includes(en), `${f.id} en 定义回潮旧错误措辞 "${en}"`);
    }
  });
}