import { test } from "node:test";
import assert from "node:assert/strict";
import {
  THRESHOLDS,
  normalizePortfolio,
  diagnoseConcentration,
  diagnoseExposure,
  diagnosePortfolioRisk,
  runFlagRules,
  buildSuggestions,
  analyzePortfolio,
  buildCoPilotContext,
  buildCoPilotSystemPrompt,
  buildCoPilotPrompt,
  parsePortfolioText,
  parsePortfolioCSV,
  buildRebalancePlan,
} from "../lib/copilot.js";

// ---------- THRESHOLDS ----------

test("THRESHOLDS: 阈值结构完整", () => {
  assert.equal(THRESHOLDS.topHoldingWarn, 0.3);
  assert.equal(THRESHOLDS.top3Warn, 0.7);
  assert.equal(THRESHOLDS.effectiveLow, 4);
  assert.equal(THRESHOLDS.effectiveGood, 8);
  assert.equal(THRESHOLDS.minHoldings, 10);
});

// ---------- normalizePortfolio ----------

test("normalizePortfolio: 数字数组 → A1.. 代号 + 权重归一", () => {
  const { items, count } = normalizePortfolio([0.5, 0.5]);
  assert.equal(count, 2);
  assert.equal(items[0].ticker, "A1");
  assert.equal(items[1].ticker, "A2");
  assert.ok(Math.abs(items[0].weight + items[1].weight - 1) < 1e-12, "权重和=1");
  assert.equal(items[0].beta, null, "无 beta → null");
});

test("normalizePortfolio: 对象 weight + beta 透传；未归一输入归一到 1", () => {
  const { items } = normalizePortfolio([
    { ticker: "AAPL", weight: 3 },
    { ticker: "MSFT", weight: 1 },
  ]);
  assert.ok(Math.abs(items[0].weight - 0.75) < 1e-12, "3:1 → 0.75");
  assert.ok(Math.abs(items[1].weight - 0.25) < 1e-12, "3:1 → 0.25");
});

test("normalizePortfolio: shares × price 作市值权重", () => {
  const { items } = normalizePortfolio([
    { ticker: "X", shares: 10, price: 100 }, // 1000
    { ticker: "Y", shares: 10, price: 300 }, // 3000
  ]);
  assert.ok(Math.abs(items[0].weight - 0.25) < 1e-12, "1000/4000=0.25");
  assert.ok(Math.abs(items[1].weight - 0.75) < 1e-12, "3000/4000=0.75");
});

test("normalizePortfolio: 包装对象 { holdings:[...] } / { positions } / { assets }", () => {
  assert.equal(normalizePortfolio({ holdings: [1, 1] }).count, 2);
  assert.equal(normalizePortfolio({ positions: [1, 1, 1] }).count, 3);
  assert.equal(normalizePortfolio({ assets: [1] }).count, 1);
});

test("normalizePortfolio: 全 0 权重 → 等权兜底；非有限 / 负 → 0", () => {
  const { items } = normalizePortfolio([0, 0, 0]);
  assert.ok(Math.abs(items[0].weight - 1 / 3) < 1e-12, "全 0 → 等权");
  const r = normalizePortfolio([1, -5, 2]);
  // -5 置 0；剩 1 与 2 → 归一 1/3, 2/3
  assert.ok(Math.abs(r.items[0].weight - 1 / 3) < 1e-12, "负权重置 0 后归一");
  assert.ok(Math.abs(r.items[2].weight - 2 / 3) < 1e-12);
});

test("normalizePortfolio: 空 / 非法输入 → count 0", () => {
  assert.equal(normalizePortfolio([]).count, 0);
  assert.equal(normalizePortfolio(null).count, 0);
  assert.equal(normalizePortfolio(undefined).count, 0);
  assert.equal(normalizePortfolio(42).count, 0, "非数组非对象 → 0");
});

// ---------- diagnoseConcentration ----------

test("diagnoseConcentration: 空 → band none, n 0", () => {
  const c = diagnoseConcentration([]);
  assert.equal(c.n, 0);
  assert.equal(c.band, "none");
  assert.equal(c.hhi, 0);
});

test("diagnoseConcentration: 单标的 → HHI=1, 等效=1, concentrated", () => {
  const c = diagnoseConcentration([1]);
  assert.ok(Math.abs(c.hhi - 1) < 1e-12, "单标的 HHI=1");
  assert.ok(Math.abs(c.effectiveAssets - 1) < 1e-12, "等效=1");
  assert.equal(c.band, "concentrated");
  assert.ok(Math.abs(c.topHoldingShare - 1) < 1e-12);
});

test("diagnoseConcentration: 等权 N → HHI=1/N, 等效=N", () => {
  assert.ok(Math.abs(diagnoseConcentration([1, 1, 1]).effectiveAssets - 3) < 1e-9, "3 等权 → 3");
  assert.ok(Math.abs(diagnoseConcentration([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]).effectiveAssets - 10) < 1e-9, "10 等权 → 10");
  assert.equal(diagnoseConcentration([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]).band, "diversified", "≥8 等效 → diversified");
  assert.equal(diagnoseConcentration([1, 1, 1, 1]).band, "moderate", "4 等效 → moderate");
});

test("diagnoseConcentration: top3Share = 前三占比", () => {
  const c = diagnoseConcentration([0.3, 0.3, 0.2, 0.1, 0.1]);
  assert.ok(Math.abs(c.top3Share - 0.8) < 1e-9, "前三 0.3+0.3+0.2=0.8");
  assert.ok(Math.abs(c.topHoldingShare - 0.3) < 1e-9, "最大 0.3");
});

// ---------- diagnoseExposure ----------

test("diagnoseExposure: 权重与 beta 长度不匹配 → available false", () => {
  assert.deepEqual(diagnoseExposure([0.5, 0.5], [1]), { beta: 0, band: "unknown", available: false });
  assert.deepEqual(diagnoseExposure([], []), { beta: 0, band: "unknown", available: false });
});

test("diagnoseExposure: 未提供任何 beta → available false", () => {
  assert.deepEqual(diagnoseExposure([0.5, 0.5], [null, null]), { beta: 0, band: "unknown", available: false });
  assert.deepEqual(diagnoseExposure([0.5, 0.5], undefined), { beta: 0, band: "unknown", available: false });
});

test("diagnoseExposure: 组合 β = Σw·β + 分级", () => {
  const e = diagnoseExposure([0.5, 0.5], [2, 0.5]); // 1.0 + 0.25 = 1.25
  assert.equal(e.available, true);
  assert.ok(Math.abs(e.beta - 1.25) < 1e-12, "β=1.25");
  assert.equal(e.band, "aggressive", "≥1.2 → aggressive");
  const d = diagnoseExposure([1], [0.3]);
  assert.equal(d.band, "defensive", "<0.5 → defensive");
});

// ---------- runFlagRules ----------

test("runFlagRules: 空组合 → []", () => {
  assert.deepEqual(runFlagRules({ concentration: { n: 0, band: "none" }, exposure: { available: false } }), []);
});

test("runFlagRules: 单票 ≥30% → single_name_concentration；前三 ≥70% → top3", () => {
  const c = diagnoseConcentration([0.3, 0.3, 0.2, 0.1, 0.1]); // top 0.3, top3 0.8
  const flags = runFlagRules({ concentration: c, exposure: { available: false }, count: 5 });
  const codes = flags.map((f) => f.code);
  assert.ok(codes.includes("single_name_concentration"), "单票 30% → flag");
  assert.ok(codes.includes("top3_concentration"), "前三 80% → flag");
  for (const f of flags) {
    assert.ok(f.level === "warn" || f.level === "info" || f.level === "good", "level 合法");
    assert.ok(typeof f.zh === "string" && f.zh.length > 0, "含 zh");
    assert.ok(typeof f.en === "string" && f.en.length > 0, "含 en");
  }
});

test("runFlagRules: concentrated → under_diversified；<10 标的 → few_holdings", () => {
  const c = diagnoseConcentration([1, 1, 1]); // 等效 3 → concentrated
  const flags = runFlagRules({ concentration: c, exposure: { available: false }, count: 3 });
  const codes = flags.map((f) => f.code);
  assert.ok(codes.includes("under_diversified"), "等效<4 → under_diversified");
  assert.ok(codes.includes("few_holdings"), "<10 标的 → few_holdings");
});

test("runFlagRules: 充分分散 + 单票<15% → well_diversified(good)", () => {
  const c = diagnoseConcentration([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]); // 等效 10, 单票 0.1
  const flags = runFlagRules({ concentration: c, exposure: { available: false }, count: 10 });
  const codes = flags.map((f) => f.code);
  assert.ok(codes.includes("well_diversified"), "分散良好 → good flag");
  assert.equal(flags.find((f) => f.code === "well_diversified").level, "good");
  assert.ok(!codes.includes("under_diversified"), "diversified 不应触发 under_diversified");
});

test("runFlagRules: aggressive / defensive beta → 对应 flag", () => {
  const c = diagnoseConcentration([0.5, 0.5]); // 等效 2 → concentrated
  const agg = runFlagRules({ concentration: c, exposure: { beta: 1.25, band: "aggressive", available: true }, count: 2 });
  assert.ok(agg.some((f) => f.code === "aggressive_beta"), "β≥1.2 → aggressive flag");
  const def = runFlagRules({ concentration: c, exposure: { beta: 0.3, band: "defensive", available: true }, count: 2 });
  assert.ok(def.some((f) => f.code === "defensive_beta"), "β<0.5 → defensive flag");
});

// ---------- buildSuggestions ----------

test("buildSuggestions: 集中 → 减仓/分散建议；无风险 → 监控兜底", () => {
  const concentrated = runFlagRules(
    { concentration: diagnoseConcentration([0.3, 0.3, 0.2, 0.1, 0.1]), exposure: { available: false }, count: 5 },
  );
  const s1 = buildSuggestions(concentrated);
  assert.ok(s1.length >= 1, "有建议");
  assert.ok(s1.every((s) => typeof s.en === "string" && typeof s.zh === "string"), "建议双语");
  const none = buildSuggestions([]);
  assert.equal(none.length, 1, "无 flag → 1 条监控兜底");
});

// ---------- analyzePortfolio (integration) ----------

test("analyzePortfolio: 空 → ok false, flags []", () => {
  const d = analyzePortfolio([]);
  assert.equal(d.ok, false);
  assert.equal(d.input.count, 0);
  assert.deepEqual(d.flags, []);
  assert.equal(d.concentration.band, "none");
});

test("analyzePortfolio: 集中组合 → ok + flags + suggestions + 权重归一", () => {
  const d = analyzePortfolio([0.3, 0.3, 0.2, 0.1, 0.1]);
  assert.equal(d.ok, true);
  assert.equal(d.input.count, 5);
  assert.ok(Math.abs(d.holdings[0].weight - 0.3) < 1e-9, "权重保留");
  const codes = d.flags.map((f) => f.code);
  assert.ok(codes.includes("single_name_concentration"), "30% 单票 → flag");
  assert.ok(codes.includes("top3_concentration"), "80% 前三 → flag");
  assert.ok(d.suggestions.length >= 1, "有建议");
  assert.equal(d.exposure.available, false, "无 beta → 不可用");
});

test("analyzePortfolio: 带 beta → exposure 可用 + 分级", () => {
  const d = analyzePortfolio([
    { ticker: "X", weight: 0.5, beta: 2 },
    { ticker: "Y", weight: 0.5, beta: 0.5 },
  ]);
  assert.equal(d.input.hasBetas, true);
  assert.equal(d.exposure.available, true);
  assert.ok(Math.abs(d.exposure.beta - 1.25) < 1e-12, "β=1.25");
  assert.equal(d.exposure.band, "aggressive");
  assert.ok(d.flags.some((f) => f.code === "aggressive_beta"), "激进 β → flag");
});

test("analyzePortfolio: 自定义阈值生效", () => {
  const d = analyzePortfolio([0.3, 0.3, 0.2, 0.1, 0.1], { thresholds: { ...THRESHOLDS, topHoldingWarn: 0.5 } });
  assert.ok(!d.flags.some((f) => f.code === "single_name_concentration"), "阈值 0.5 → 30% 不触发");
});


// ---------- buildCoPilotContext / buildCoPilotSystemPrompt ----------

test("buildCoPilotContext: 含确定性事实 + 本地无外部数据声明；不编造数字", () => {
  const d = analyzePortfolio([0.3, 0.3, 0.2, 0.1, 0.1]);
  const ctx = buildCoPilotContext(d);
  assert.match(ctx, /PORTFOLIO DIAGNOSIS/);
  assert.match(ctx, /no external data/i);
  assert.match(ctx, /30\.0%/); // 最大单票
  assert.match(ctx, /80\.0%/); // 前三
  assert.doesNotMatch(ctx, /99\.9%/, "不应出现未计算的数字（反幻觉）");
});

test("buildCoPilotContext: 默认英文；lang=zh 输出中文 flag", () => {
  const d = analyzePortfolio([0.3, 0.3, 0.2, 0.1, 0.1]);
  assert.match(buildCoPilotContext(d), /effective diversification/i, "默认英文");
  assert.match(buildCoPilotContext(d, { lang: "zh" }), /单票|集中|分散/, "zh → 中文");
});

test("buildCoPilotSystemPrompt: 含反幻觉 / 非投资建议 / 本地 / 事实块", () => {
  const d = analyzePortfolio([0.3, 0.3, 0.2, 0.1, 0.1]);
  const sys = buildCoPilotSystemPrompt(buildCoPilotContext(d));
  assert.match(sys, /not investment advice/i, "非投资建议");
  assert.match(sys, /never fabricate/i, "反幻觉");
  assert.match(sys, /device|local/i, "本地");
  assert.match(sys, /\[Portfolio diagnosis\]/, "含事实块");
  assert.match(sys, /30\.0%/); // 事实已嵌入
  assert.match(sys, /default English/i, "默认英文");
  assert.match(buildCoPilotSystemPrompt("", { lang: "zh" }), /默认中文/, "zh 语言规则");
});

test("buildCoPilotPrompt: 一步产出 { diagnosis, context, system } 且 system 含 context", () => {
  const out = buildCoPilotPrompt([0.3, 0.3, 0.2, 0.1, 0.1]);
  assert.ok(out.diagnosis && out.diagnosis.ok, "diagnosis.ok");
  assert.ok(typeof out.context === "string" && out.context.length > 0, "context 非空");
  assert.ok(out.system.includes(out.context), "system 嵌入 context");
});


// ---------- diagnosePortfolioRisk (前向风险 via lib/risk.js) ----------

const RISK_HOLDINGS = [
  { ticker: "AAPL", weight: 30, beta: 1.3 },
  { ticker: "MSFT", weight: 25, beta: 1.1 },
  { ticker: "GLD", weight: 20, beta: 0.1 },
  { ticker: "BND", weight: 15, beta: 0.3 },
  { ticker: "TLT", weight: 10, beta: -0.2 },
];

test("diagnosePortfolioRisk: 有 β 的持仓 → VaR/CVaR/MDD 正数且 ES ≥ VaR", () => {
  const d = analyzePortfolio(RISK_HOLDINGS, { marketVol: 0.15, seed: 7, nPaths: 500 });
  assert.ok(d.risk && d.risk.available, "risk.available");
  assert.ok(d.risk.var95 > 0, "var95 > 0");
  assert.ok(d.risk.cvar95 > 0, "cvar95 > 0");
  assert.ok(d.risk.mdd95 > 0, "mdd95 > 0");
  assert.ok(d.risk.cvar95 >= d.risk.var95 - 1e-6, "CVaR ≥ VaR");
  assert.equal(d.risk.horizon, 252, "default horizon");
});

test("diagnosePortfolioRisk: null / 空持仓 → null", () => {
  assert.equal(diagnosePortfolioRisk(null), null);
  assert.equal(diagnosePortfolioRisk({ concentration: { n: 0 } }), null);
});

test("diagnosePortfolioRisk: 确定性 同 seed → 同 var95；不同 seed 一般不同", () => {
  const a = diagnosePortfolioRisk(analyzePortfolio(RISK_HOLDINGS), { seed: 11, nPaths: 300 });
  const b = diagnosePortfolioRisk(analyzePortfolio(RISK_HOLDINGS), { seed: 11, nPaths: 300 });
  assert.equal(a.var95, b.var95, "same seed → same var95");
  const c = diagnosePortfolioRisk(analyzePortfolio(RISK_HOLDINGS), { seed: 99, nPaths: 300 });
  assert.notEqual(a.var95, c.var95, "diff seed → diff var95");
});

test("diagnosePortfolioRisk: 市场波动越大 → VaR 越大（单调）", () => {
  const low = diagnosePortfolioRisk(analyzePortfolio(RISK_HOLDINGS), { marketVol: 0.1, seed: 5, nPaths: 500 });
  const high = diagnosePortfolioRisk(analyzePortfolio(RISK_HOLDINGS), { marketVol: 0.3, seed: 5, nPaths: 500 });
  assert.ok(high.var95 > low.var95, "higher vol → higher VaR");
});

test("buildCoPilotContext 含前向风险行（含 β）", () => {
  const ctx = buildCoPilotContext(analyzePortfolio(RISK_HOLDINGS));
  assert.match(ctx, /Forward risk/);
  assert.match(ctx, /95% VaR/);
});

// ---------- parsePortfolioText ----------

test("parsePortfolioText: 空 / 纯注释 → []", () => {
  assert.deepEqual(parsePortfolioText(""), []);
  assert.deepEqual(parsePortfolioText("   \n  "), []);
  assert.deepEqual(parsePortfolioText("# comment\n; another\n// js"), []);
});

test("parsePortfolioText: 逐行 TICKER [weight] [beta]，TICKER 归一为大写", () => {
  const items = parsePortfolioText("aapl 30 1.5\nmsft 25\n; note\n  glD  10  0.8 ");
  assert.equal(items.length, 3, "忽略注释行 + 空行");
  assert.equal(items[0].ticker, "AAPL");
  assert.equal(items[0].weight, 30);
  assert.equal(items[0].beta, 1.5);
  assert.equal(items[1].ticker, "MSFT");
  assert.equal(items[1].weight, 25);
  assert.equal(items[1].beta, undefined, "只有 ticker+weight 时无 beta");
  assert.equal(items[2].ticker, "GLD");
  assert.equal(items[2].weight, 10);
  assert.equal(items[2].beta, 0.8);
});

test("parsePortfolioText: 仅 ticker → 无 weight/beta（等权）", () => {
  const items = parsePortfolioText("AAPL\nMSFT");
  assert.equal(items[0].ticker, "AAPL");
  assert.equal(items[0].weight, undefined);
  assert.equal(items[0].beta, undefined);
});

test("parsePortfolioText: JSON 数组 / 带 holdings 的对象", () => {
  const arr = parsePortfolioText('[{"ticker":"AAPL","weight":1},{"ticker":"MSFT","weight":2}]');
  assert.equal(arr.length, 2);
  assert.equal(arr[0].ticker, "AAPL");
  const wrapped = parsePortfolioText('{"holdings":[{"ticker":"X","weight":1}]}');
  assert.equal(wrapped[0].ticker, "X");
});

test("parsePortfolioText: 与 normalizePortfolio + analyzePortfolio 串联", () => {
  const items = parsePortfolioText("AAPL 30\nMSFT 30\nGLD 20\nBND 10\nQQQ 10");
  const d = analyzePortfolio(items);
  assert.equal(d.ok, true);
  assert.equal(d.input.count, 5);
  // 30/30/20/10/10 → 单票 30%、前三 80%
  assert.ok(d.flags.some((f) => f.code === "single_name_concentration"));
  assert.ok(d.flags.some((f) => f.code === "top3_concentration"));
});

test("parsePortfolioText: 非法 JSON 回退逐行解析", () => {
  // 以 [ 开头但不是合法 JSON → 回退逐行
  const items = parsePortfolioText("[ AAPL 30\nMSFT 20");
  assert.ok(items.length >= 1, "回退逐行");
  assert.equal(items[0].ticker, "AAPL");
});


// ---------- parsePortfolioCSV (CSV 导入) ----------

test("parsePortfolioCSV: 逗号/制表符 + 表头/注释 → 归一持仓", () => {
  const items = parsePortfolioCSV("ticker,weight,beta\nAAPL,30,1.3\nmsft\t25\t1.1\n# comment\nGLD,20,0.1");
  assert.equal(items.length, 3, "忽略表头 + 注释");
  assert.equal(items[0].ticker, "AAPL");
  assert.equal(items[0].weight, 30);
  assert.equal(items[0].beta, 1.3);
  assert.equal(items[1].ticker, "MSFT", "制表符分隔 + 大写归一");
});

test("parsePortfolioCSV: 空 / 纯注释 → []", () => {
  assert.deepEqual(parsePortfolioCSV(""), []);
  assert.deepEqual(parsePortfolioCSV("# only a comment\n; another"), []);
});

// ---------- buildRebalancePlan（续作⑥：集中度 → 可执行等权再平衡交易清单）----------

test("buildRebalancePlan: 空诊断 / null / {} → available:false，trades 空", () => {
  for (const d of [{ holdings: [] }, null, undefined, {}]) {
    const p = buildRebalancePlan(d);
    assert.equal(p.available, false, `d=${JSON.stringify(d)}`);
    assert.deepEqual(p.trades, []);
    assert.equal(p.turnover, 0);
  }
});

test("buildRebalancePlan: 集中 3:1 → 等权 0.5/0.5，1 买 1 卖，turnover≈0.5，netFlow≈0（再分配守恒）", () => {
  const p = buildRebalancePlan({ holdings: [{ ticker: "A", weight: 0.75 }, { ticker: "B", weight: 0.25 }] });
  assert.equal(p.available, true);
  assert.equal(p.n, 2);
  assert.ok(Math.abs(p.targetWeight - 0.5) < 1e-9, "等权目标=0.5");
  assert.equal(p.activeTrades.length, 2);
  const a = p.activeTrades.find((t) => t.ticker === "A");
  const b = p.activeTrades.find((t) => t.ticker === "B");
  assert.equal(a.action, "sell", "0.75→0.5 减仓");
  assert.equal(b.action, "buy", "0.25→0.5 加仓");
  assert.ok(Math.abs(p.turnover - 0.5) < 1e-6, "单边换手=Σ|Δ|=0.5");
  assert.ok(Math.abs(p.netFlow) < 1e-6, "再分配守恒 → netFlow≈0");
});

test("buildRebalancePlan: 3 只 [0.6,0.3,0.1] → activeTrades 按 |Δ| 降序，等效资产升至 3", () => {
  const p = buildRebalancePlan({
    holdings: [
      { ticker: "A", weight: 0.6 },
      { ticker: "B", weight: 0.3 },
      { ticker: "C", weight: 0.1 },
    ],
  });
  // 目标 1/3；|Δ|: A=0.2667 > C=0.2333 > B=0.0333 → 降序 A,C,B
  assert.deepEqual(p.activeTrades.map((t) => t.ticker), ["A", "C", "B"], "按 |Δ| 降序");
  assert.ok(Math.abs(p.turnover - 0.5333) < 1e-3, "换手≈0.5333");
  assert.ok(Math.abs(p.netFlow) < 1e-3, "netFlow≈0");
  assert.ok(p.concentrationAfter > p.concentrationBefore, "等权后等效资产上升");
  assert.ok(Math.abs(p.concentrationAfter - 3) < 1e-6, "3 只等权 → 等效资产=3");
});

test("buildRebalancePlan: 已等权 → available 但 activeTrades 空、turnover 0", () => {
  const p = buildRebalancePlan({ holdings: [{ ticker: "A", weight: 0.5 }, { ticker: "B", weight: 0.5 }] });
  assert.equal(p.available, true);
  assert.equal(p.activeTrades.length, 0, "已等权 → 无交易");
  assert.equal(p.turnover, 0);
});

test("buildRebalancePlan: 单持仓 → available 但无法再分散进自身（activeTrades 空）", () => {
  const p = buildRebalancePlan({ holdings: [{ ticker: "A", weight: 1 }] });
  assert.equal(p.available, true);
  assert.equal(p.n, 1);
  assert.equal(p.activeTrades.length, 0, "单持仓 100% 已是等权");
  assert.ok(Math.abs(p.targetWeight - 1) < 1e-9);
});

test("buildRebalancePlan: eps 阈值过滤噪音（Δ<eps 视为 hold）；默认 eps 下显著偏差仍交易", () => {
  const tiny = buildRebalancePlan(
    { holdings: [{ ticker: "A", weight: 0.5001 }, { ticker: "B", weight: 0.4999 }] },
    { eps: 0.01 },
  );
  assert.equal(tiny.activeTrades.length, 0, "Δ=0.0001 < eps=0.01 → 滤成 hold");
  assert.equal(tiny.turnover, 0);
  const big = buildRebalancePlan({ holdings: [{ ticker: "A", weight: 0.7 }, { ticker: "B", weight: 0.3 }] });
  assert.equal(big.activeTrades.length, 2, "默认 eps=1e-4 下 0.7/0.3 偏差 → 交易");
});

test("buildRebalancePlan: holdings 缺失时回退 input 经 normalizePortfolio 归一", () => {
  const p = buildRebalancePlan({ input: [{ ticker: "A", weight: 3 }, { ticker: "B", weight: 1 }] });
  assert.equal(p.available, true);
  assert.equal(p.activeTrades.length, 2, "3:1 → 等权 → 2 笔");
});

test("buildRebalancePlan: PII-free 不变量（输出绝不夹带 creator_email / 假设自由文本）", () => {
  const p = buildRebalancePlan({
    creator_email: "creator@secret.com",
    holdings: [
      { ticker: "AAPL", weight: 0.8, creator_email: "evil@example.com", assumptions: "secret free text 假设" },
      { ticker: "MSFT", weight: 0.2 },
    ],
  });
  const blob = JSON.stringify(p);
  assert.ok(!/example\.com|secret\.com|creator_email|assumptions|secret free text/.test(blob), "输出不含 PII / 自由文本");
  for (const t of p.trades) {
    assert.ok(typeof t.ticker === "string" && Number.isFinite(t.from) && Number.isFinite(t.to) && Number.isFinite(t.delta));
    assert.ok(!/creator_email|assumptions/.test(JSON.stringify(t)), "逐笔不含 PII 字段");
  }
});

