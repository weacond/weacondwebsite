// tests/digest.test.mjs — 每日信号简报生成器单元测试（node:test，§0{hhhh} 迁移）
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDailyDigest,
  buildDailyDigestLive,
  buildDigestFromSignals,
  formatDigestText,
} from "../lib/digest.js";
import { buildSignalApi, DEFAULT_UNIVERSE } from "../lib/signalApi.js";

test("生成简报：含 date/engine/top/topSignal", () => {
  const d = buildDailyDigest({ date: "2026-01-01", generatedAt: "2026-01-01T00:00:00.000Z" });
  assert.equal(d.date, "2026-01-01");
  assert.ok(Array.isArray(d.top) && d.top.length > 0, "有 top 信号");
  assert.ok(d.topSignal && d.topSignal.ticker, "有 topSignal");
  assert.ok(/非投资建议|not investment advice/.test(d.disclaimer), "含免责");
});

test("topN 可定制", () => {
  assert.equal(buildDailyDigest({ topN: 1 }).top.length, 1);
  assert.equal(buildDailyDigest({ topN: 5 }).top.length, 5);
  assert.equal(buildDailyDigest({ topN: 100 }).top.length, 6, "不超过标的池");
});

test("确定性：固定 date/generatedAt → 相同输出", () => {
  const a = buildDailyDigest({ date: "2026-01-01", generatedAt: "2026-01-01T00:00:00.000Z" });
  const b = buildDailyDigest({ date: "2026-01-01", generatedAt: "2026-01-01T00:00:00.000Z" });
  assert.deepEqual(a, b);
});

test("top 按盈利概率降序", () => {
  const d = buildDailyDigest();
  for (let i = 1; i < d.top.length; i++)
    assert.ok(d.top[i - 1].probOfProfit >= d.top[i].probOfProfit, "降序");
});

test("riskOfTheDay = IV Rank 最高者", () => {
  const d = buildDailyDigest();
  assert.ok(d.riskOfTheDay, "有风险焦点");
  // 风险焦点的 ivRank 应 >= 任一 top 的 ivRank
  const topMaxIv = Math.max(...d.top.map((s) => s.ivRank));
  assert.ok(d.riskOfTheDay.ivRank >= topMaxIv, "风险焦点 ivRank 最高");
});

test("空标的池 → top 空、topSignal/risk null", () => {
  const d = buildDailyDigest({ universe: [] });
  assert.equal(d.top.length, 0);
  assert.equal(d.topSignal, null);
  assert.equal(d.riskOfTheDay, null);
});

test("formatDigestText 含信号 ticker + 免责，纯文本无 HTML", () => {
  const d = buildDailyDigest({ date: "2026-01-01", generatedAt: "x" });
  const txt = formatDigestText(d, "zh");
  assert.ok(/非投资建议/.test(txt), "含免责");
  assert.ok(!/<[a-z]/i.test(txt), "无 HTML 标签");
  assert.ok(/[A-Z]{2,}/.test(txt), "含 ticker");
});

test("formatDigestText 空对象 → 空串", () => {
  assert.equal(formatDigestText({}, "zh"), "");
  assert.equal(formatDigestText(null, "en"), "");
});

test("dataMode 默认 estimated，可覆盖", () => {
  assert.equal(buildDailyDigest().dataMode, "estimated");
  assert.equal(buildDailyDigest({ dataMode: "live" }).dataMode, "live");
});

// ── §0{hhhh}：诚实 dataMode 标注 + live 简报 ─────────────────────────────

test("formatDigestText 诚实标注 dataMode（zh/en 三态）", () => {
  for (const mode of ["live", "partial", "estimated"]) {
    const d = buildDailyDigest({ dataMode: mode, generatedAt: "x" });
    const zh = formatDigestText(d, "zh");
    const en = formatDigestText(d, "en");
    assert.ok(/数据模式/.test(zh), `zh 含数据模式行（${mode}）`);
    assert.ok(/Data mode/.test(en), `en 含 data mode 行（${mode}）`);
    assert.ok(!/<[a-z]/i.test(zh), "仍无 HTML");
  }
  // 无 dataMode 的旧对象不渲染该行（向后兼容）
  assert.ok(!/数据模式/.test(formatDigestText({ date: "x", top: [] }, "zh")));
});

test("buildDigestFromSignals：从 /api/signals 响应组装（客户端 enrich 共用）", () => {
  const api = buildSignalApi(undefined, undefined, {
    generatedAt: "x",
    dataMode: "partial",
  });
  const d = buildDigestFromSignals(api, { date: "2026-01-01" });
  assert.equal(d.date, "2026-01-01");
  assert.equal(d.dataMode, "partial");
  assert.equal(d.top.length, 3, "默认 topN=3");
  assert.ok(d.topSignal && d.topSignal.ticker);
});

test("buildDailyDigestLive({enrich})：三态 dataMode 如实透传", async () => {
  const mkEnrich = (liveFlags) => async (u) => ({
    universe: u.map((x, i) => ({ ...x, live: liveFlags[i] === true })),
    total: u.length,
  });
  const all = DEFAULT_UNIVERSE.map(() => true);
  const some = DEFAULT_UNIVERSE.map((_, i) => i < 2);
  const none = DEFAULT_UNIVERSE.map(() => false);

  const dLive = await buildDailyDigestLive({ enrich: mkEnrich(all), generatedAt: "x" });
  assert.equal(dLive.dataMode, "live", "全 live → live");

  const dPartial = await buildDailyDigestLive({ enrich: mkEnrich(some), generatedAt: "x" });
  assert.equal(dPartial.dataMode, "partial", "部分 live → partial（诚实）");

  const dEst = await buildDailyDigestLive({ enrich: mkEnrich(none), generatedAt: "x" });
  assert.equal(dEst.dataMode, "estimated", "全失败 → estimated");

  // 三态都保持简报结构完整（top/topSignal/disclaimer）
  for (const d of [dLive, dPartial, dEst]) {
    assert.ok(Array.isArray(d.top) && d.top.length === 3);
    assert.ok(d.topSignal);
    assert.ok(/非投资建议|not investment advice/.test(d.disclaimer));
  }
});

test("buildDailyDigestLive：enrich 抛错 → 优雅回退 estimated 演示简报（端点绝不挂）", async () => {
  const d = await buildDailyDigestLive({
    enrich: async () => {
      throw new Error("AV down");
    },
    generatedAt: "x",
  });
  assert.equal(d.dataMode, "estimated");
  assert.ok(Array.isArray(d.top) && d.top.length === 3);
  assert.ok(d.topSignal, "回退后仍有演示 topSignal");
});

test("buildDailyDigestLive：无 enrich 注入且无 key → 零触网 estimated", async () => {
  const saved = process.env.ALPHA_VANTAGE_API_KEY;
  delete process.env.ALPHA_VANTAGE_API_KEY;
  try {
    const d = await buildDailyDigestLive({ generatedAt: "x" });
    assert.equal(d.dataMode, "estimated");
    assert.ok(Array.isArray(d.top) && d.top.length === 3);
  } finally {
    if (saved !== undefined) process.env.ALPHA_VANTAGE_API_KEY = saved;
  }
});
