// lib/mastery.js — 间隔重复 / 掌握度引擎（SuperMemo-2）单一事实源
//
// 角色：把站内教育内容（学习路径 lib/learningPath / 词典 lib/glossary / 电子书）的「学一次」
// 升级为「按记忆曲线复习 + 掌握度」——是学习路径的「留存 / 掌握」层。纯逻辑、确定性、
// 可注入时钟（now 为 ms），供 tests/mastery.test.mjs 无网络单测；优雅降级（非法输入 →
// 默认卡 / 空汇总，绝不抛、绝不 NaN）；隐私（卡只含 id + 学习状态，绝不含 PII / 订阅）。
//
// 算法（SM-2，Piotr Wozniak，间隔重复的工业标准）：
//   每张卡持有 易度 EF（≥ EF_MIN）、连续成功次数 reps、间隔 interval（天）、到期 dueMs。
//   一次复习给出质量 q∈[0,5]：q≥3 = 回忆成功，q<3 = 失败（回炉重学）。
//   - 成功：reps==0 → I=1；reps==1 → I=6；reps≥2 → I=round(I×EF)；随后 reps++，
//           EF += 0.1 − (5−q)×(0.08 + (5−q)×0.02)，并钳到 ≥ EF_MIN；due = now + I·天。
//   - 失败：reps 归 0、I 回到 1（次日重学）、EF 不变（经典 SM-2），lapses++，due = now + 1·天。
//   掌握：interval ≥ 阈值（默认 21 天，约 3 周记忆曲线首站）。
//
// 设计意图（方向）：「学习路径」回答「学什么 / 顺序」，本模块回答「学没学会 / 何时复习」，
// 二者互补。掌握度 = 已掌握卡数 / 总卡数，且对「更高质量」的复习单调不减（见测试断言）。

// 模块级常量（单一事实源）
export const EF_START = 2.5; // 新卡默认易度
export const EF_MIN = 1.3; // 易度下限（SM-2 经典下限）
export const MASTERED_INTERVAL_DAYS = 21; // 默认「掌握」阈值（约 3 周）
export const DAY_MS = 86400000; // 一天毫秒（纯常量，便于单测注入 now）

// 质量归一化：钳到 [0,5] 整数；非法（非有限数 / 越界 / 非数）→ 视同 0（最保守：当失败）
function clampQuality(q) {
  const n = Number(q);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(5, Math.round(n)));
}

// 是否回忆成功（q≥3）
function isRecallSuccess(q) {
  return q >= 3;
}

// 由 (卡, 质量) 求下一间隔（天）与下一易度——纯函数，便于单测锚定 SM-2 数学。
function nextSchedule(card, q) {
  const ef = Number.isFinite(card.ef) ? card.ef : EF_START;
  const reps = Number.isFinite(card.reps) ? card.reps : 0;
  const curInterval = Number.isFinite(card.interval) ? card.interval : 1;
  let interval;
  let newEf = ef;
  if (isRecallSuccess(q)) {
    if (reps === 0) interval = 1;
    else if (reps === 1) interval = 6;
    else interval = Math.round(ef * curInterval);
    // 易度更新（SM-2）：q=5 最温和（+0.1）、q=3 最严（−0.14）
    newEf = ef + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
    if (newEf < EF_MIN) newEf = EF_MIN;
  } else {
    interval = 1; // 失败回炉，次日重学；EF 不变（经典 SM-2）
  }
  return { interval: Math.max(1, interval), ef: newEf };
}

// 规范化一张卡：缺失/非法字段 → 默认；绝不抛、绝不 NaN。
export function normalizeCard(card) {
  const c = card && typeof card === "object" ? card : {};
  const ef = Number.isFinite(c.ef) ? Math.max(EF_MIN, Number(c.ef)) : EF_START;
  const reps = Number.isFinite(c.reps) ? Math.max(0, Math.floor(Number(c.reps))) : 0;
  const interval = Number.isFinite(c.interval) ? Math.max(0, Math.floor(Number(c.interval))) : 0;
  const lapses = Number.isFinite(c.lapses) ? Math.max(0, Math.floor(Number(c.lapses))) : 0;
  const correct = Number.isFinite(c.correct) ? Math.max(0, Math.floor(Number(c.correct))) : 0;
  const dueMs = c.dueMs != null && Number.isFinite(Number(c.dueMs)) ? Number(c.dueMs) : null;
  const threshold = MASTERED_INTERVAL_DAYS;
  return {
    id: c.id != null ? String(c.id) : null,
    ef,
    reps,
    interval,
    lapses,
    correct,
    dueMs,
    lastQuality:
      c.lastQuality != null && Number.isFinite(Number(c.lastQuality))
        ? clampQuality(c.lastQuality)
        : null,
    mastered: interval >= threshold,
  };
}

// 新建一张卡（从未复习）：EF=2.5、reps=0、interval=0、dueMs=now（立刻可复习）。
export function newCard(now = 0) {
  return {
    id: null,
    ef: EF_START,
    reps: 0,
    interval: 0,
    lapses: 0,
    correct: 0,
    dueMs: Number.isFinite(now) ? now : null,
    lastQuality: null,
    mastered: false,
  };
}

// 一次复习：返回更新后的新卡（不改动入参，纯函数）。
// @param {object} card     卡（可部分，内部 normalize）
// @param {number} quality  0–5（钳到 [0,5]）
// @param {number} [nowMs]  当前时刻 ms（默认 0）
// @param {number} [thresholdDays] 掌握阈值（默认 MASTERED_INTERVAL_DAYS）
export function scheduleCard(card, quality, nowMs = 0, thresholdDays = MASTERED_INTERVAL_DAYS) {
  const c = normalizeCard(card);
  const q = clampQuality(quality);
  const { interval, ef } = nextSchedule(c, q);
  const success = isRecallSuccess(q);
  const reps = success ? c.reps + 1 : 0;
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  const threshold = Number.isFinite(thresholdDays)
    ? Math.max(0, Number(thresholdDays))
    : MASTERED_INTERVAL_DAYS;
  return {
    ...c,
    ef,
    reps,
    interval,
    lapses: c.lapses + (success ? 0 : 1),
    correct: c.correct + (success ? 1 : 0),
    dueMs: now + interval * DAY_MS,
    lastQuality: q,
    mastered: interval >= threshold,
  };
}

// 是否已掌握（interval ≥ 阈值）
export function isMastered(card, thresholdDays = MASTERED_INTERVAL_DAYS) {
  const c = normalizeCard(card);
  const threshold = Number.isFinite(thresholdDays)
    ? Math.max(0, Number(thresholdDays))
    : MASTERED_INTERVAL_DAYS;
  return c.interval >= threshold;
}

// 是否到期：从未复习（dueMs=null）→ 立即到期；或 dueMs ≤ now
export function isDue(card, nowMs = 0) {
  const c = normalizeCard(card);
  if (c.dueMs == null) return true;
  const now = Number.isFinite(nowMs) ? nowMs : Infinity;
  return c.dueMs <= now;
}

// 给定一批卡与 now，返回「到期」子集（保留原顺序，规范化）
export function dueCards(cards, nowMs = 0) {
  return (Array.isArray(cards) ? cards : []).map(normalizeCard).filter((c) => isDue(c, nowMs));
}

// 掌握度 = 已掌握卡数 / 总卡数（0..1）；空集合 → 0（不除零）
export function masteryScore(cards, thresholdDays = MASTERED_INTERVAL_DAYS) {
  const arr = Array.isArray(cards) ? cards : [];
  if (arr.length === 0) return 0;
  const mastered = arr.filter((c) => isMastered(c, thresholdDays)).length;
  return mastered / arr.length;
}

// 下一次复习时刻（所有卡中最早的 dueMs；从未复习 dueMs=null → 视为现在到期）；无卡 → null。
// 语义：「下一张要复习的卡何时到期」，供 UI 提示「距下次复习」——无论过去/未来都给出最早时刻。
export function nextDue(cards, nowMs = 0) {
  const arr = Array.isArray(cards) ? cards : [];
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  let earliest = null;
  for (const raw of arr) {
    const c = normalizeCard(raw);
    const when = c.dueMs == null ? now : c.dueMs; // 从未复习 → 现在即到期
    if (earliest == null || when < earliest) earliest = when;
  }
  return earliest;
}

// 编排：把一批 { id, quality } 复习应用到一组卡（按 id 匹配），返回更新后的卡集 + 可审计汇总。
// 镜像项目「runX」主线：纯逻辑、注入 now、graceful（未知 id 计入 ignored，不阻断其余；
// 非法 attempt 跳过，绝不抛）。
// @param {object[]} [cards]     卡集
// @param {object[]} [attempts]  [{ id, quality }]
// @param {number} [nowMs]
// @param {number} [thresholdDays]
// @returns {{ cards:object[], summary:object }}
export function reviewSession(cards, attempts, nowMs = 0, thresholdDays = MASTERED_INTERVAL_DAYS) {
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  const byId = new Map();
  for (const raw of Array.isArray(cards) ? cards : []) {
    const c = normalizeCard(raw);
    const key = c.id != null ? c.id : "__anon" + byId.size;
    byId.set(key, c);
  }
  let reviewed = 0;
  let mastered = 0;
  let lapses = 0;
  let ignored = 0;
  for (const att of Array.isArray(attempts) ? attempts : []) {
    if (!att || att.id == null) continue;
    const key = String(att.id);
    if (!byId.has(key)) {
      ignored += 1;
      continue;
    }
    const updated = scheduleCard(byId.get(key), att.quality, now, thresholdDays);
    updated.id = key;
    byId.set(key, updated);
    reviewed += 1;
    if (updated.mastered) mastered += 1;
    if (!isRecallSuccess(clampQuality(att.quality))) lapses += 1;
  }
  const all = Array.from(byId.values());
  return {
    cards: all,
    summary: {
      total: byId.size,
      reviewed,
      ignored,
      mastered,
      lapses,
      masteryScore: masteryScore(all, thresholdDays),
    },
  };
}

// 测试用：导出内部原语（便于锚定 SM-2 数学与质量钳制）
export const __test = { clampQuality, isRecallSuccess, nextSchedule };

