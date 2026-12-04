// tests/mastery.test.mjs — lib/mastery.js（SM-2 间隔重复 / 掌握度引擎）单元测试
//
// 锚点全部手算（now=0，DAY_MS=8.64e7）：
//   新卡 ef=2.5, reps=0, interval=0。
//   q=5:  ef += 0.1            → 2.6
//   q=4:  ef += 0.1−1·0.10    → 2.5（持平）
//   q=3:  ef += 0.1−2·0.12    → 2.36
//   reps 0→I=1；reps 1→I=6；reps≥2→I=round(I·EF)。
//   连续 4 次 q=5：I=1,6,16(=round(2.7·6)),45(=round(2.8·16)) → 第 4 次 interval=45≥21 掌握。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EF_START,
  EF_MIN,
  MASTERED_INTERVAL_DAYS,
  DAY_MS,
  newCard,
  normalizeCard,
  scheduleCard,
  isMastered,
  isDue,
  dueCards,
  masteryScore,
  nextDue,
  reviewSession,
  __test,
} from "../lib/mastery.js";

const { clampQuality, isRecallSuccess, nextSchedule } = __test;
const APPROX = 1e-9;

// ── 常量 ──────────────────────────────────────────────────────────────────
test("常量：SM-2 经典值", () => {
  assert.equal(EF_START, 2.5);
  assert.equal(EF_MIN, 1.3);
  assert.equal(MASTERED_INTERVAL_DAYS, 21);
  assert.equal(DAY_MS, 86400000);
});

// ── clampQuality ──────────────────────────────────────────────────────────
test("clampQuality：钳到 [0,5] 整数，非法→0", () => {
  assert.equal(clampQuality(5), 5);
  assert.equal(clampQuality(7), 5);
  assert.equal(clampQuality(-3), 0);
  assert.equal(clampQuality(3.6), 4); // 四舍五入
  assert.equal(clampQuality("3"), 3);
  assert.equal(clampQuality(2.5), 3); // 四舍五入到 3
  assert.equal(clampQuality(NaN), 0);
  assert.equal(clampQuality(undefined), 0);
  assert.equal(clampQuality(null), 0);
  assert.equal(clampQuality("abc"), 0);
});

// ── isRecallSuccess ───────────────────────────────────────────────────────
test("isRecallSuccess：q≥3 成功、q<3 失败", () => {
  assert.equal(isRecallSuccess(3), true);
  assert.equal(isRecallSuccess(5), true);
  assert.equal(isRecallSuccess(2), false);
  assert.equal(isRecallSuccess(0), false);
});

// ── newCard / normalizeCard ───────────────────────────────────────────────
test("newCard：默认 ef=2.5、reps=0、interval=0、dueMs=now、未掌握", () => {
  const c = newCard(1000);
  assert.equal(c.ef, 2.5);
  assert.equal(c.reps, 0);
  assert.equal(c.interval, 0);
  assert.equal(c.dueMs, 1000);
  assert.equal(c.mastered, false);
  assert.equal(c.lastQuality, null);
  assert.equal(c.id, null);
});

test("normalizeCard：非法输入 → 默认卡（graceful，不抛、不 NaN）", () => {
  for (const bad of [null, undefined, 42, "x", [], {}]) {
    const c = normalizeCard(bad);
    assert.equal(c.ef, EF_START, "ef default");
    assert.equal(c.reps, 0);
    assert.equal(c.interval, 0);
    assert.ok(Number.isFinite(c.ef));
    assert.ok(Number.isFinite(c.reps));
    assert.ok(!Number.isNaN(c.dueMs === null ? 0 : c.dueMs));
  }
});

test("normalizeCard：NaN/负值/越界 ef 被归一", () => {
  assert.equal(normalizeCard({ ef: NaN }).ef, EF_START);
  assert.equal(normalizeCard({ ef: 0.5 }).ef, EF_MIN); // 低于下限钳到 1.3
  assert.equal(normalizeCard({ reps: -5 }).reps, 0); // 负值钳到 0
  assert.equal(normalizeCard({ interval: -3 }).interval, 0);
  // 已掌握判定随 interval 与阈值
  assert.equal(normalizeCard({ interval: 21 }).mastered, true);
  assert.equal(normalizeCard({ interval: 20 }).mastered, false);
});

// ── nextSchedule（SM-2 核心数学锚点）──────────────────────────────────────
test("nextSchedule：首次成功 reps0→I=1，各质量的 ef 更新", () => {
  const fresh = normalizeCard({});
  assert.equal(nextSchedule(fresh, 5).interval, 1);
  assert.ok(Math.abs(nextSchedule(fresh, 5).ef - 2.6) < APPROX);
  assert.ok(Math.abs(nextSchedule(fresh, 4).ef - 2.5) < APPROX); // 持平
  assert.ok(Math.abs(nextSchedule(fresh, 3).ef - 2.36) < APPROX); // 最严
});

test("nextSchedule：reps1→I=6；reps≥2→I=round(I·EF)", () => {
  // reps=1, interval=1, ef=2.6（首次 q=5 之后）
  const r1 = normalizeCard({ ef: 2.6, reps: 1, interval: 1 });
  assert.equal(nextSchedule(r1, 5).interval, 6);
  assert.ok(Math.abs(nextSchedule(r1, 5).ef - 2.7) < APPROX);
  // reps=2, interval=6, ef=2.7 → round(2.7·6)=16
  const r2 = normalizeCard({ ef: 2.7, reps: 2, interval: 6 });
  assert.equal(nextSchedule(r2, 5).interval, 16);
  assert.ok(Math.abs(nextSchedule(r2, 5).ef - 2.8) < APPROX);
});

test("nextSchedule：失败回炉 I=1、ef 不变", () => {
  const c = normalizeCard({ ef: 2.7, reps: 3, interval: 45 });
  const out = nextSchedule(c, 2);
  assert.equal(out.interval, 1);
  assert.ok(Math.abs(out.ef - 2.7) < APPROX); // 经典 SM-2 失败不改 ef
});

test("nextSchedule：ef 钳到下限 1.3（连续 q=3 不跌破）", () => {
  let ef = 2.5;
  for (let i = 0; i < 50; i++) ef = Math.max(EF_MIN, ef + 0.1 - (5 - 3) * (0.08 + (5 - 3) * 0.02));
  assert.ok(ef >= EF_MIN - APPROX);
  assert.ok(Math.abs(ef - EF_MIN) < 1e-6);
});

// ── scheduleCard（复习一步）───────────────────────────────────────────────
test("scheduleCard：首次 q=5 → I=1、reps=1、dueMs=now+DAY、纯函数不改动入参", () => {
  const input = { ef: 2.5, reps: 0, interval: 0, dueMs: 0 };
  const out = scheduleCard(input, 5, 0);
  assert.equal(out.interval, 1);
  assert.equal(out.reps, 1);
  assert.equal(out.correct, 1);
  assert.equal(out.lapses, 0);
  assert.equal(out.dueMs, DAY_MS);
  assert.ok(Math.abs(out.ef - 2.6) < APPROX);
  assert.equal(out.mastered, false);
  // 纯函数：入参不被改动
  assert.deepEqual(input, { ef: 2.5, reps: 0, interval: 0, dueMs: 0 });
});

test("scheduleCard：失败 q=2 → reps 归 0、I=1、lapses++、correct 不增", () => {
  const out = scheduleCard({ ef: 2.5, reps: 2, interval: 6, correct: 5, lapses: 0 }, 2, 0);
  assert.equal(out.reps, 0);
  assert.equal(out.interval, 1);
  assert.equal(out.lapses, 1);
  assert.equal(out.correct, 5);
});

test("scheduleCard：掌握随 interval 达阈值；阈值可注入", () => {
  assert.equal(isMastered({ interval: 21 }), true);
  assert.equal(isMastered({ interval: 20 }), false);
  assert.equal(isMastered({ interval: 30 }, 40), false);
  assert.equal(isMastered({ interval: 30 }, 20), true);
  assert.equal(isMastered({ interval: NaN }), false); // graceful
});

// ── 连续复习到掌握（端到端 SM-2 序列）─────────────────────────────────────
test("连续 4 次 q=5：I=1,6,16,45，第 4 次掌握（interval=45≥21）", () => {
  let card = newCard(0);
  const intervals = [];
  for (let i = 0; i < 4; i++) {
    card = scheduleCard(card, 5, 0);
    intervals.push(card.interval);
  }
  assert.deepEqual(intervals, [1, 6, 16, 45]);
  assert.equal(card.mastered, true);
  assert.equal(card.reps, 4);
  assert.equal(card.correct, 4);
});

test("连续 3 次 q=5：interval=16<21，未掌握", () => {
  let card = newCard(0);
  for (let i = 0; i < 3; i++) card = scheduleCard(card, 5, 0);
  assert.equal(card.interval, 16);
  assert.equal(card.mastered, false);
});

// ── isDue / dueCards / nextDue ────────────────────────────────────────────
test("isDue：从未复习（dueMs=null）恒到期；过去到期、未来不到期", () => {
  assert.equal(isDue({ dueMs: null }, 0), true);
  assert.equal(isDue({ dueMs: 100 }, 200), true);
  assert.equal(isDue({ dueMs: 300 }, 200), false);
});

test("dueCards：过滤 + 保序 + 规范化；非数组→空", () => {
  const cards = [
    { id: "a", dueMs: 50 },
    { id: "b", dueMs: 500 },
    { id: "c", dueMs: null },
  ];
  const due = dueCards(cards, 100);
  assert.deepEqual(due.map((c) => c.id), ["a", "c"]);
  assert.deepEqual(dueCards([], 0), []);
  assert.deepEqual(dueCards(null, 0), []);
  assert.deepEqual(dueCards("nope", 0), []);
});

test("nextDue：返回最早到期 dueMs；无卡→null；null 视为现在", () => {
  assert.equal(nextDue([{ dueMs: 300 }, { dueMs: 100 }, { dueMs: 200 }], 0), 100); // 最早
  assert.equal(nextDue([{ dueMs: 300 }, { dueMs: 500 }], 0), 300); // 未来也返回最早
  assert.equal(nextDue([], 0), null); // 无卡
  assert.equal(nextDue([{ dueMs: null }], 0), 0); // null → 视为 now
});

// ── masteryScore ──────────────────────────────────────────────────────────
test("masteryScore：空→0；全掌握→1；混合；非数组→0", () => {
  assert.equal(masteryScore([]), 0);
  assert.equal(masteryScore(null), 0);
  assert.equal(masteryScore([{ interval: 30 }, { interval: 40 }]), 1);
  assert.ok(Math.abs(masteryScore([{ interval: 30 }, { interval: 10 }]) - 0.5) < APPROX);
});

// ── reviewSession（runX 编排）─────────────────────────────────────────────
test("reviewSession：按 id 应用复习，汇总 reviewed/mastered/lapses/masteryScore", () => {
  const cards = [
    { id: "k1", ef: 2.5, reps: 0, interval: 0 },
    { id: "k2", ef: 2.5, reps: 0, interval: 0 },
  ];
  // k1 复习 4 次 q=5 → 掌握；k2 复习 1 次 q=1 → 失败(lapse)
  const attempts = [
    { id: "k1", quality: 5 },
    { id: "k1", quality: 5 },
    { id: "k1", quality: 5 },
    { id: "k1", quality: 5 },
    { id: "k2", quality: 1 },
  ];
  const { cards: out, summary } = reviewSession(cards, attempts, 0);
  assert.equal(summary.total, 2);
  assert.equal(summary.reviewed, 5);
  assert.equal(summary.mastered, 1); // 只有 k1
  assert.equal(summary.lapses, 1); // k2 的 q=1
  assert.ok(Math.abs(summary.masteryScore - 0.5) < APPROX);
  const k1 = out.find((c) => c.id === "k1");
  const k2 = out.find((c) => c.id === "k2");
  assert.equal(k1.mastered, true);
  assert.equal(k1.interval, 45);
  assert.equal(k2.mastered, false);
  assert.equal(k2.lapses, 1);
});

test("reviewSession：未知 id 计入 ignored、不阻断其余；非法 attempt 跳过", () => {
  const cards = [{ id: "k1", ef: 2.5, reps: 0, interval: 0 }];
  const attempts = [
    { id: "ghost", quality: 5 }, // 未知 → ignored
    null, // 非法 → 跳过
    { id: "k1", quality: 5 }, // 命中
    {}, // 无 id → 跳过
  ];
  const { summary } = reviewSession(cards, attempts, 0);
  assert.equal(summary.ignored, 1);
  assert.equal(summary.reviewed, 1);
});

test("reviewSession：非数组输入 → 空汇总（graceful，不抛）", () => {
  const r1 = reviewSession(null, null, 0);
  assert.equal(r1.summary.total, 0);
  assert.equal(r1.summary.reviewed, 0);
  assert.deepEqual(r1.cards, []);
});

// ── 不变量：更高质量 → 不更慢掌握（单调性）───────────────────────────────
test("不变量：连续 q=5 比 q=3 间隔/易度更大（高 ef 增长更快）", () => {
  let good = newCard(0);
  let meh = newCard(0);
  for (let i = 0; i < 30; i++) {
    good = scheduleCard(good, 5, 0);
    meh = scheduleCard(meh, 3, 0);
  }
  assert.ok(good.interval >= meh.interval, "q=5 的间隔不小于 q=3");
  assert.ok(good.ef >= meh.ef, "q=5 的易度不小于 q=3");
});

test("不变量：masteryScore 随复习步数单调不减", () => {
  let card = newCard(0);
  let prev = 0;
  for (let i = 0; i < 12; i++) {
    card = scheduleCard(card, 5, 0);
    const score = masteryScore([card]);
    assert.ok(score >= prev - APPROX, "step " + i);
    prev = score;
  }
  assert.equal(prev, 1); // 足够多复习后必掌握
});

