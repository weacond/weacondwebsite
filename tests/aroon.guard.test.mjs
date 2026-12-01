// tests/aroon.guard.test.mjs — 阿隆指标 Aroon（lib/aroon.js）理论不变量
//
// 锁定：
//   ① 上涨→bullish(Up>Down)、下跌/反转→bearish(Down>Up)
//   ② 值域 [0,100]：up/down∈[0,100]；oscillator=up−down∈[−100,100]
//   ③ 数据不足(<period 根)→valid:false；绝不抛
//   ④ 反空测：上涨序列 up 接近 100、下跌序列 down 接近 100
//   ⑤ 图表全序列无 NaN、长度匹配、有效点 >0
//   ⑥ 预设全部合法
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aroonSummary,
  AROON_PRESETS,
} from "../lib/aroon.js";

// ① 上涨→bullish、下跌/反转→bearish
test("① 上涨→bullish、下跌/反转→bearish", () => {
  assert.equal(aroonSummary(AROON_PRESETS.uptrend).signal, "bullish");
  assert.equal(aroonSummary(AROON_PRESETS.downtrend).signal, "bearish");
  assert.equal(aroonSummary(AROON_PRESETS.reversal).signal, "bearish");
});

// ② 值域 [0,100]
test("② up/down∈[0,100]，oscillator∈[−100,100]", () => {
  for (const p of Object.values(AROON_PRESETS)) {
    const r = aroonSummary(p);
    assert.ok(r.up >= 0 && r.up <= 100, `${p.id} up∈[0,100]`);
    assert.ok(r.down >= 0 && r.down <= 100, `${p.id} down∈[0,100]`);
    assert.ok(
      Math.abs(r.oscillator - (r.up - r.down)) < 1e-9,
      `${p.id} oscillator=up−down`
    );
    assert.ok(
      r.oscillator >= -100 && r.oscillator <= 100,
      `${p.id} oscillator∈[−100,100]`
    );
  }
});

// ③ 数据不足→valid:false；绝不抛
test("③ 数据不足→valid:false；绝不抛", () => {
  const r = aroonSummary({ series: "101,99,100\n102,100,101\n103,101,102", period: 14 });
  assert.equal(r.valid, false);
  assert.ok(r.minLen > 3, "minLen 应>3");
  assert.doesNotThrow(() => aroonSummary({}));
  assert.doesNotThrow(() => aroonSummary({ series: "abc" }));
});

// ④ 反空测：上涨 up 接近 100、下跌 down 接近 100
test("④ 上涨 up 接近 100、下跌 down 接近 100", () => {
  const up = aroonSummary(AROON_PRESETS.uptrend);
  const dn = aroonSummary(AROON_PRESETS.downtrend);
  assert.ok(up.up > 80, `上涨 up(${up.up}) 应接近 100`);
  assert.ok(dn.down > 80, `下跌 down(${dn.down}) 应接近 100`);
});

// ⑤ 图表全序列无 NaN、长度匹配
test("⑤ 图表全序列无 NaN、长度匹配", () => {
  const r = aroonSummary(AROON_PRESETS.uptrend);
  const u = r.chart.up;
  const d = r.chart.down;
  assert.equal(u.length, d.length, "up 与 down 等长");
  assert.ok(u.filter((v) => typeof v === "number" && Number.isFinite(v)).length > 0, "有有效点");
  for (const v of u.concat(d)) {
    assert.ok(!(typeof v === "number" && Number.isNaN(v)), "无 NaN");
  }
});

// ⑥ 预设全部合法
test("AROON_PRESETS 全部合法", () => {
  for (const p of Object.values(AROON_PRESETS)) {
    const r = aroonSummary(p);
    assert.ok(r.valid, `${p.id} 应有效`);
    assert.ok(r.count > 0, `${p.id} 应有样本`);
    assert.ok(typeof r.up === "number" && typeof r.down === "number", `${p.id} up/down 应为数字`);
  }
});
