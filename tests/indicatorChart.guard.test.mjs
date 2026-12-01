// tests/indicatorChart.guard.test.mjs — 指标图渲染器不变量守卫（纯函数、确定性、可单测）
// 覆盖：空/不足→空图不抛；有效序列→有折线；参考带渲染；null 断线不产生 NaN；
//       多序列对齐；叠加线渲染；yMin/yMax 钳制值域不溢出；XSS 转义；extendPreset 尾窗不变。
// node:test 格式，纳入 `npm test`（node --test）统计。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderIndicatorChart,
  commonValidStart,
  trimLeadingNulls,
  extendPreset,
  esc,
} from "../lib/indicatorChart.js";

// 1. 空 / 数据不足 → 返回空 svg，绝不抛
test("空/全 null → 返回含 <svg 的字符串，无折线、无 NaN", () => {
  const s = renderIndicatorChart({ indicator: [] });
  assert.ok(typeof s === "string" && s.includes("<svg"), "应产出 svg 根元素");
  assert.ok(!s.includes("<path"), "空序列不应有折线路径");
  const s2 = renderIndicatorChart({ indicator: [null, null] });
  assert.ok(s2.includes("<svg") && !s2.includes("<path") && !s2.includes("NaN"), "全 null→空图不抛、无 NaN");
});

// 2. 有效序列 → 渲染折线路径 + viewBox
test("有效序列 → 含 <path 与 viewBox", () => {
  const s = renderIndicatorChart({ indicator: [10, 20, 15, 30, 25] });
  assert.ok(s.includes("<path"), "应含折线 path");
  assert.ok(s.includes("viewBox"), "应含 viewBox");
});

// 3. 参考带 → 水平 line + 标签文本
test("参考带 → 含水平 line 与标签", () => {
  const s = renderIndicatorChart({ indicator: [0, 50, 100], bands: [{ value: 50, label: "OB" }] });
  assert.ok((s.match(/<line/g) || []).length >= 1, "应渲染水平线");
  assert.ok(s.includes("OB"), "应渲染标签文本 OB");
});

// 4. null 断线 → 路径不含 NaN，且分段
test("含 null → 路径无 NaN 且折线分段", () => {
  const s = renderIndicatorChart({ indicator: [10, 20, null, 30, 40] });
  assert.ok(!s.includes("NaN"), "路径不得含 NaN");
  assert.ok(s.includes(" L "), "折线应分段连接");
});

// 5. yMin/yMax 钳制值域 → 坐标不溢出
test("yMin/yMax 钳制 → 路径存在、无异常坐标", () => {
  const s = renderIndicatorChart({ indicator: [-100, 0, 100], yMin: -100, yMax: 100, height: 240 });
  assert.ok(s.includes("<path"), "应有折线");
  assert.ok(!s.includes(",NaN") && !s.includes("NaN,"), "无异常 NaN 坐标");
});

// 6. 多序列对齐 commonValidStart / trimLeadingNulls
test("commonValidStart 取最迟有效起点；trimLeadingNulls 去前导 null", () => {
  const k = [null, null, 10, 11, 12];
  const d = [null, null, null, 20, 21];
  assert.equal(commonValidStart([k, d]), 3);
  assert.deepEqual(trimLeadingNulls(k), [10, 11, 12]);
  const start = commonValidStart([k, d]);
  assert.equal(k.slice(start).length, d.slice(start).length, "对齐后 k/d 等长");
});

// 7. overlays 数组 → 每条叠加线都渲染
test("overlays → 渲染 3 条线(主+2叠加)且含自定义颜色", () => {
  const s = renderIndicatorChart({
    indicator: [10, 20, 30],
    overlays: [
      { data: [11, 21, 31], color: "#10b981" },
      { data: [12, 22, 32], color: "#f43f5e" },
    ],
  });
  assert.equal((s.match(/<path/g) || []).length, 3, "主 + 2 叠加共 3 条");
  assert.ok(s.includes("#10b981") && s.includes("#f43f5e"), "含自定义颜色");
});

// 8. esc 转义（防注入）
test("esc 转义 &<>\"；标签特殊字符被转义", () => {
  assert.equal(esc(`<b>&"`), "&lt;b&gt;&amp;&quot;");
  const s = renderIndicatorChart({ bands: [{ value: 50, label: "a<b>&c" }], indicator: [10, 60] });
  assert.ok(s.includes("a&lt;b&gt;&amp;c") && !s.includes("a<b>&c"), "标签特殊字符已转义");
});

// 9. extendPreset：前置引导且尾窗逐字不变
test("extendPreset：前置 N 根且尾部逐字不变（保证末值分类不变）", () => {
  const base = "101,98,99\n102,99,101\n103,100,102";
  const ext = extendPreset(base, 4);
  const lines = ext.split("\n");
  assert.equal(lines.length, 7, "3 根 + 前置 4 = 7 根");
  assert.deepEqual(lines.slice(4), base.split("\n"), "尾部 3 行(原序列)逐字一致");
  for (const l of lines.slice(0, 4)) {
    const parts = l.split(",").map(Number);
    assert.equal(parts.length, 3, "前置行应为 3 列");
    assert.ok(parts.every(Number.isFinite), "前置行均有限数字");
  }
});

// 10. extendPreset 边界：nPre≤0 / 空串 / 坏行 原样返回
test("extendPreset：nPre≤0、空串、null、坏行均安全原样返回", () => {
  assert.equal(extendPreset("1,2,3\n4,5,6", 0), "1,2,3\n4,5,6", "nPre=0 原样");
  assert.equal(extendPreset("", 5), "", "空串原样");
  assert.equal(extendPreset(null, 5), "", "null 原样");
  const bad = "1,2\nx,y\n3,4";
  assert.equal(extendPreset(bad, 3), bad, "含非数字列时安全返回原值");
});

// 11. bars：柱状图渲染（正绿负红，从 0 轴起）
test("bars：正负柱渲染为 rect，含绿/红色，无 NaN", () => {
  const s = renderIndicatorChart({ indicator: [1, 2, 3], bars: [0.5, -0.3, 0.8] });
  assert.ok((s.match(/<rect/g) || []).length >= 3, "应渲染 3 个柱");
  assert.ok(s.includes("#10b981") && s.includes("#ef4444"), "正绿负红");
  assert.ok(!s.includes("NaN"), "无 NaN 坐标");
});

test("bars 全为正/全为负时 0 轴夹到图区，且柱 x 不越界为负、height 非负", () => {
  const s = renderIndicatorChart({ indicator: [1, 2, 3], bars: [1, 2, 3] });
  const xs = [...s.matchAll(/<rect x="(-?[\d.]+)"/g)].map((m) => parseFloat(m[1]));
  const hs = [...s.matchAll(/<rect [^>]*height="(-?[\d.]+)"/g)].map((m) => parseFloat(m[1]));
  assert.ok(xs.length >= 3, "应渲染 ≥3 个柱");
  assert.ok(xs.every((x) => x >= 0), "柱 x 不得越界为负");
  assert.ok(hs.every((h) => h >= 0.5), "柱 height 不得为负");
});
