// tests/supertrend.guard.test.mjs — 超级趋势 Supertrend（lib/supertrend.js）理论不变量
//
// 锁定：
//   ① 上涨→bullish、下跌→bearish（信号分类正确）
//   ② 末端方向：上涨→up、下跌→down
//   ③ 数据不足(<period+1 根)→valid:false；绝不抛
//   ④ 反空测：倍数 mult 越大，上涨序列 Supertrend 线越宽松(末值越低)
//   ⑤ 图表全序列无 NaN、长度匹配、有效点 >0
//   ⑥ 预设全部合法
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  supertrendSummary,
  SUPERTREND_PRESETS,
} from "../lib/supertrend.js";

// ① 上涨→bullish、下跌→bearish
test("① 上涨→bullish、下跌→bearish", () => {
  assert.equal(supertrendSummary(SUPERTREND_PRESETS.uptrend).signal, "bullish");
  assert.equal(supertrendSummary(SUPERTREND_PRESETS.downtrend).signal, "bearish");
});

// ② 末端方向
test("② 末端方向 上涨→up、下跌→down", () => {
  assert.equal(supertrendSummary(SUPERTREND_PRESETS.uptrend).direction, "up");
  assert.equal(supertrendSummary(SUPERTREND_PRESETS.downtrend).direction, "down");
});

// ③ 数据不足→valid:false；绝不抛
test("③ 数据不足→valid:false；绝不抛", () => {
  const r = supertrendSummary({ series: "101,99,100\n102,100,101\n103,101,102", period: 10 });
  assert.equal(r.valid, false);
  assert.ok(r.minLen > 3, "minLen 应>3");
  assert.doesNotThrow(() => supertrendSummary({}));
  assert.doesNotThrow(() => supertrendSummary({ series: "abc" }));
});

// ④ 反空测：倍数越大，上涨序列 Supertrend 线越宽松(末值越低)
test("④ 倍数越大 Supertrend 线越宽松(上涨序列末值更低)", () => {
  const s = SUPERTREND_PRESETS.uptrend.series;
  const narrow = supertrendSummary({ series: s, period: 10, mult: 2 });
  const wide = supertrendSummary({ series: s, period: 10, mult: 5 });
  assert.ok(
    wide.supertrend < narrow.supertrend,
    `mult=5 的 Supertrend(${wide.supertrend}) 应低于 mult=2(${narrow.supertrend})`
  );
});

// ⑤ 图表全序列无 NaN、长度匹配、有效点 >0
test("⑤ 图表全序列无 NaN、长度匹配", () => {
  const r = supertrendSummary(SUPERTREND_PRESETS.uptrend);
  const st = r.chart.supertrend;
  const cl = r.chart.close;
  assert.equal(st.length, cl.length, "supertrend 与 close 等长");
  assert.ok(st.filter((v) => typeof v === "number" && Number.isFinite(v)).length > 0, "有有效点");
  for (const v of st) {
    assert.ok(!(typeof v === "number" && Number.isNaN(v)), "无 NaN");
  }
});

// ⑥ 预设全部合法
test("SUPERTREND_PRESETS 全部合法", () => {
  for (const p of Object.values(SUPERTREND_PRESETS)) {
    const r = supertrendSummary(p);
    assert.ok(r.valid, `${p.id} 应有效`);
    assert.ok(r.count > 0, `${p.id} 应有样本`);
    assert.ok(typeof r.supertrend === "number", `${p.id} Supertrend 应为数字`);
  }
});
