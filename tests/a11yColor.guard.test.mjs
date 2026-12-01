// tests/a11yColor.guard.test.mjs — WCAG 1.4.1「Use of Color」金融场景守卫
//
// 风险/回撤/评级在金融 UI 里是高度承载判断的信号。WCAG 1.4.1 要求：颜色【不得】作为
// 唯一的信息传达方式——否则红绿色盲用户无法分辨「低风险 vs 极高风险」。
//
// 仓库数据层已采用「颜色 + 文字」双通道（每个分类函数都返回 {label, labelEn, color}），
// 但此前无任何守卫锁死这一不变量。本守卫跨【全输入域】（含边界/空/极端档）驱动三个
// 分类函数，断言每个分支都同时给出【中文 label、英文 labelEn、color】三件套——
// 任一分支退化为「纯颜色」（漏 label / labelEn）即让此测试 fail，而非悄悄伤及色盲用户。
//
// 覆盖：riskTier（按最大回撤分层）、rGrade（单笔 R 结果）、gradePerformance（综合业绩）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { riskTier } from "../lib/riskDashboard.js";
import { rGrade } from "../lib/rMultiple.js";
import { gradePerformance, scorecardForPreset, TRADE_PRESETS } from "../lib/performance.js";

// 双通道不变量：分类结果必须同时含 中/英文文字标签 与 颜色，且三者均非空。
function assertDualChannel(obj, ctx) {
  assert.ok(obj && typeof obj === "object", `${ctx}: 分类结果应为对象`);
  assert.ok(
    typeof obj.label === "string" && obj.label.trim() !== "",
    `${ctx}: 缺/空中文 label（颜色成唯一信号，伤色盲用户）→ ${JSON.stringify(obj)}`,
  );
  assert.ok(
    typeof obj.labelEn === "string" && obj.labelEn.trim() !== "",
    `${ctx}: 缺/空英文 labelEn（颜色成唯一信号）→ ${JSON.stringify(obj)}`,
  );
  assert.ok(
    typeof obj.color === "string" && obj.color.trim() !== "",
    `${ctx}: 缺/空 color → ${JSON.stringify(obj)}`,
  );
}

// —— riskTier：按最大回撤分 0~4 五档，含 NaN/缺字段（回退 slate）——
test("riskTier：全回撤区间 + 空/NaN 边界，每档均颜色+中英双标签", () => {
  // mdd 覆盖：NaN(0 档) / 低 / 中 / 高 / 极高 + 各档边界
  const cases = [
    { label: "空对象→0档", d: {} },
    { label: "无 drawdown→0档", d: { drawdown: {} } },
    { label: "mdd=NaN→0档", d: { drawdown: { mdd: NaN } } },
    { label: "低风险(0.05)", d: { drawdown: { mdd: 0.05 } } },
    { label: "中风险(0.15)", d: { drawdown: { mdd: 0.15 } } },
    { label: "高风险(0.30)", d: { drawdown: { mdd: 0.3 } } },
    { label: "极高风险(0.50)", d: { drawdown: { mdd: 0.5 } } },
  ];
  const tiers = new Set();
  for (const c of cases) {
    const r = riskTier(c.d);
    assertDualChannel(r, `riskTier[${c.label}]`);
    tiers.add(r.tier);
  }
  // 至少覆盖到 0 档（空）与 4 档（极高），确保全跨度都被双通道覆盖
  assert.ok(tiers.has(0), "应覆盖 0 档（空/NaN 回退）");
  assert.ok(tiers.has(4), "应覆盖 4 档（极高风险）");
});

// —— rGrade：单笔 R 结果，跨 -∞..+∞ 全区间 6 档 ——
test("rGrade：R 全区间 6 档，每档均颜色+中英双标签", () => {
  // 覆盖：大亏(≤-1) / 小亏(-1..0) / 打平(0) / 小盈(0..1) / 盈利(1..3) / 大盈(≥3)
  const rValues = [-3, -1, -0.5, 0, 0.5, 1, 2, 3, 5];
  const grades = new Set();
  for (const r of rValues) {
    const g = rGrade(r);
    assertDualChannel(g, `rGrade(r=${r})`);
    grades.add(g.grade);
  }
  assert.equal(grades.size, 6, "应覆盖全部 6 个 R 档位");
});

// —— gradePerformance：综合业绩评级，跨 0~5 全档 + 空 ——
test("gradePerformance：空 + 各预设，每档均颜色+中英双标签", () => {
  // 空分档
  assertDualChannel(gradePerformance({ empty: true }), "gradePerformance[empty]");
  assertDualChannel(gradePerformance(undefined), "gradePerformance[undefined]");
  // 各预设覆盖不同评级档（edge / losing / highWinLowPayoff 等）
  const grades = new Set();
  for (const key of Object.keys(TRADE_PRESETS)) {
    const sc = scorecardForPreset(key);
    const g = gradePerformance(sc);
    assertDualChannel(g, `gradePerformance[preset=${key}]`);
    grades.add(g.grade);
  }
  assert.ok(grades.size >= 2, "预设应覆盖 ≥2 个不同评级档");
});

// —— 反例自检：纯颜色对象应被本不变量判为违规（确认守卫不是空转）——
test("守卫有效性：纯颜色对象（无 label）会被 assertDualChannel 判违规", () => {
  assert.throws(
    () => assertDualChannel({ color: "rose" }, "纯颜色"),
    /label/,
    "纯颜色（缺 label）必须触发失败，否则守卫无意义",
  );
});
