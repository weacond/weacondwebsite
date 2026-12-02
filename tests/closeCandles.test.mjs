// tests/closeCandles.test.mjs — 可选真实 OHLC 蜡烛路径（lib/bollinger.js、lib/macd.js）
//
// 背景：§0ai 把布林/MACD 的 K 线明确标注为「收盘价合成」(high=low=close)。
// §0aj 进一步给两 summary 增加可选 `candles` 入参：提供真实 {high,low,close} 时，
// 图例蜡烛改用真实影线（synthesizedCandles=false）；缺省仍回退收盘价合成（向后兼容）。
// 指标数学基于收盘价，故喂真实蜡烛与喂其收盘价序列结果一致。
import { test } from "node:test";
import assert from "node:assert/strict";
import { bollingerSummary } from "../lib/bollinger.js";
import { macdSummary } from "../lib/macd.js";

// 24 根真实蜡烛：high=close+2, low=close-1，收盘价 100,101,...,123
const REAL = Array.from({ length: 24 }, (_, i) => ({
  high: 100 + i + 2,
  low: 100 + i - 1,
  close: 100 + i,
}));

test("布林：提供真实蜡烛 → 用真实影线，synthesizedCandles=false", () => {
  const r = bollingerSummary({ candles: REAL, period: 20, stdDev: 2 });
  assert.ok(r.valid);
  assert.equal(r.chart.synthesizedCandles, false, "提供 candles 时不应再标记为合成");
  // 真实影线：high≠low（不再 high=low=close）
  assert.ok(r.chart.candles[0].high > r.chart.candles[0].low, "首根应有真实上/下影线");
  assert.equal(r.chart.candles.length, 24, "candles 与输入等长");
});

test("布林：缺 candles → 回退收盘价合成，synthesizedCandles=true", () => {
  const closes = REAL.map((c) => c.close).join(",");
  const r = bollingerSummary({ series: closes, period: 20, stdDev: 2 });
  assert.ok(r.valid);
  assert.equal(r.chart.synthesizedCandles, true, "无 candles 时应标记为合成");
  // 合成蜡烛 high=low=close
  assert.equal(r.chart.candles[0].high, r.chart.candles[0].close, "合成 high=close");
  assert.equal(r.chart.candles[0].low, r.chart.candles[0].close, "合成 low=close");
});

test("布林：真实蜡烛与同收盘价序列的指标值一致（数学基于收盘价）", () => {
  const closes = REAL.map((c) => c.close).join(",");
  const viaCandles = bollingerSummary({ candles: REAL, period: 20, stdDev: 2 });
  const viaSeries = bollingerSummary({ series: closes, period: 20, stdDev: 2 });
  assert.ok(Math.abs(viaCandles.mid - viaSeries.mid) < 1e-9, "中轨应一致");
  assert.ok(Math.abs(viaCandles.upper - viaSeries.upper) < 1e-9, "上轨应一致");
  assert.ok(Math.abs(viaCandles.lower - viaSeries.lower) < 1e-9, "下轨应一致");
  assert.equal(viaCandles.signal, viaSeries.signal, "信号判定应一致");
});

test("布林：非正/缺字段蜡烛被剔除，且与收盘价序列剔除口径一致", () => {
  // 混入非法行：high<=0、low<=0、缺 close
  const mixed = [
    { high: 102, low: 99, close: 100 },
    { high: -5, low: 99, close: 101 }, // high<=0 剔除
    { high: 103, low: 0, close: 102 }, // low<=0 剔除
    { close: 103 }, // 缺 high/low → num=0 剔除
    { high: 106, low: 103, close: 104 },
  ];
  const r = bollingerSummary({ candles: mixed, period: 3, stdDev: 2 });
  // 仅 2 根合法 → 不足 period=3
  assert.equal(r.valid, false, "非法蜡烛剔除后样本不足应 invalid");
  assert.equal(r.count, 2, "应仅剩 2 根合法蜡烛");
});

test("MACD：提供真实蜡烛 → 用真实影线，synthesizedCandles=false", () => {
  const r = macdSummary({ candles: REAL, fast: 5, slow: 13, signal: 5 });
  assert.ok(r.valid);
  assert.equal(r.chart.synthesizedCandles, false);
  assert.ok(r.chart.candles[0].high > r.chart.candles[0].low, "首根应有真实影线");
});

test("MACD：缺 candles → 回退合成，且与同收盘价序列 MACD 值一致", () => {
  const closes = REAL.map((c) => c.close).join(",");
  const viaCandles = macdSummary({ candles: REAL, fast: 5, slow: 13, signal: 5 });
  const viaSeries = macdSummary({ series: closes, fast: 5, slow: 13, signal: 5 });
  assert.equal(viaSeries.chart.synthesizedCandles, true);
  assert.ok(Math.abs(viaCandles.macd - viaSeries.macd) < 1e-9, "MACD 值应一致");
  assert.ok(Math.abs(viaCandles.signal - viaSeries.signal) < 1e-9, "signal 值应一致");
  assert.ok(Math.abs(viaCandles.histogram - viaSeries.histogram) < 1e-9, "histogram 值应一致");
});

test("两库对空/异常 candles 不抛", () => {
  assert.doesNotThrow(() => bollingerSummary({ candles: [] }));
  assert.doesNotThrow(() => bollingerSummary({ candles: [null, { high: 0 }] }));
  assert.doesNotThrow(() => macdSummary({ candles: [] }));
  assert.doesNotThrow(() => macdSummary({ candles: undefined }));
});