import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDeck, loadProgress, serializeProgress, mergeDeckProgress,
  sessionQueue, applyGrade, sessionSummary, daysUntilDue,
  PROGRESS_KEY, PROGRESS_VERSION, DEFAULT_SESSION_LIMIT,
} from "../lib/reviewDeck.js";
import { GLOSSARY } from "../lib/glossary.js";

const NOW = 1733100000000;

test("§reviewDeck{deck} 从真实词典组堆：非空、id 唯一、双语齐全", () => {
  const deck = buildDeck(GLOSSARY);
  assert.ok(deck.length >= 50, `词典应产出足量卡片（当前 ${deck.length}）`);
  const ids = deck.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, "id 应唯一");
  for (const c of deck) {
    assert.ok(c.term && c.def, "zh 内容非空");
    assert.ok(c.termEn, "en 内容非空");
  }
});

test("§reviewDeck{deck} 防重/防非法：重复 id 丢弃、null 条目跳过", () => {
  const dup = [
    { id: "a", term: "A", def: "da" },
    { id: "a", term: "A2", def: "da2" },
    null,
    { term: "no-id" },
  ];
  const deck = buildDeck(dup);
  assert.equal(deck.length, 1);
  assert.equal(deck[0].term, "A"); // 先见先得
});

test("§reviewDeck{progress} loadProgress 优雅降级：null/坏 JSON/版本不符 → 空进度", () => {
  for (const bad of [null, "", "not json{", "{", JSON.stringify({ version: 999, cards: {} }), 42]) {
    const p = loadProgress(bad, NOW);
    assert.deepEqual(p.cards, {});
    assert.equal(p.version, PROGRESS_VERSION);
  }
  // 合法进度 + 卡状态规范化（非法字段→默认）
  const p = loadProgress(JSON.stringify({ version: PROGRESS_VERSION, cards: { ivrank: { ef: "x", reps: 3, interval: 7, dueMs: NOW } } }), NOW);
  assert.equal(p.cards.ivrank.ef, 2.5); // 非法 ef → 默认
  assert.equal(p.cards.ivrank.reps, 3);
  assert.equal(p.cards.ivrank.id, "ivrank");
});

test("§reviewDeck{progress} serialize→load 往返一致", () => {
  const cards = { sharpe: { id: "sharpe", ef: 2.3, reps: 2, interval: 6, lapses: 0, correct: 2, dueMs: NOW + 86400000, lastQuality: 4, mastered: false } };
  const json = serializeProgress(cards);
  const loaded = loadProgress(json, NOW);
  assert.equal(loaded.cards.sharpe.ef, 2.3);
  assert.equal(loaded.cards.sharpe.dueMs, NOW + 86400000);
  assert.equal(loaded.cards.sharpe.mastered, false);
});

test("§reviewDeck{merge} 无进度卡立即到期；有进度卡保留状态", () => {
  const deck = buildDeck(GLOSSARY).slice(0, 3);
  const merged = mergeDeckProgress(deck, { version: PROGRESS_VERSION, cards: {} }, NOW);
  assert.equal(merged.length, deck.length);
  for (const c of merged) assert.ok(c.dueMs != null && c.dueMs <= NOW, "新卡立即可复习");
  // 带进度：某卡 interval=30（已掌握）
  const withProgress = mergeDeckProgress(deck, { version: PROGRESS_VERSION, cards: { [deck[0].id]: { ef: 2.5, reps: 3, interval: 30, dueMs: NOW + 30 * 86400000 } } }, NOW);
  assert.equal(withProgress[0].interval, 30);
  assert.equal(withProgress[0].mastered, true);
  assert.equal(withProgress[0].term, deck[0].term, "内容字段保留");
});

test("§reviewDeck{queue} 会话队列：上限截断 + dueMs 升序（过期在前）", () => {
  const deck = buildDeck(GLOSSARY).slice(0, 20);
  const merged = mergeDeckProgress(deck, { version: PROGRESS_VERSION, cards: {} }, NOW);
  const q = sessionQueue(merged, NOW, 5);
  assert.equal(q.length, 5, "截断到 limit");
  assert.equal(DEFAULT_SESSION_LIMIT, 12);
  // 造一张过期卡（dueMs 在过去）应排最前
  merged[7].dueMs = NOW - 5 * 86400000;
  const q2 = sessionQueue(merged, NOW, 3);
  assert.equal(q2[0].id, merged[7].id, "过期卡排最前");
});

test("§reviewDeck{grade} applyGrade：Good→interval 1；Again→lapses+1；不可变", () => {
  const deck = buildDeck(GLOSSARY).slice(0, 2);
  const merged = mergeDeckProgress(deck, { version: PROGRESS_VERSION, cards: {} }, NOW);
  const before = JSON.stringify(merged);
  const { cards: next, updated } = applyGrade(merged, merged[0].id, 4, NOW);
  assert.equal(updated.reps, 1);
  assert.equal(updated.interval, 1); // SM-2: reps0 成功 → 1 天
  assert.ok(updated.dueMs > NOW);
  assert.equal(JSON.stringify(merged), before, "入参不可变");
  const again = applyGrade(next, next[1].id, 1, NOW);
  assert.equal(again.updated.lapses, 1); // 失败回炉
  assert.equal(again.updated.reps, 0);
  assert.equal(again.updated.interval, 1);
});

test("§reviewDeck{summary} 摘要：due/mastered/score/nextDue 数学正确", () => {
  const deck = buildDeck(GLOSSARY).slice(0, 10);
  const merged = mergeDeckProgress(deck, { version: PROGRESS_VERSION, cards: {} }, NOW);
  const s0 = sessionSummary(merged, NOW);
  assert.equal(s0.total, 10);
  assert.equal(s0.due, 10, "全部新卡到期");
  assert.equal(s0.mastered, 0);
  assert.equal(s0.score, 0);
  // 把 4 张推到掌握（interval 30）
  for (let i = 0; i < 4; i++) { merged[i].interval = 30; merged[i].mastered = true; merged[i].dueMs = NOW + 30 * 86400000; }
  const s1 = sessionSummary(merged, NOW);
  assert.equal(s1.due, 6);
  assert.equal(s1.mastered, 4);
  assert.ok(Math.abs(s1.score - 0.4) < 1e-9);
  // 剩余 6 张新卡 dueMs=NOW → 全局最早到期就是现在
  assert.equal(s1.nextDueMs, NOW);
  assert.equal(daysUntilDue(merged, NOW), 0);
  // 只看已掌握的 4 张 → 下次到期 30 天后
  assert.equal(daysUntilDue(merged.slice(0, 4), NOW), 30);
});

test("§reviewDeck{summary} 空集合优雅：全 0/null，不除零不抛", () => {
  const s = sessionSummary([], NOW);
  assert.deepEqual(s, { total: 0, due: 0, mastered: 0, score: 0, nextDueMs: null });
  assert.equal(daysUntilDue([], NOW), null);
  assert.equal(daysUntilDue(null, NOW), null);
});

test("§reviewDeck{const} 存储键带版本（防旧数据语义冲突）", () => {
  assert.equal(PROGRESS_KEY, "weacond.review.v1");
  assert.ok(PROGRESS_KEY.includes("v1"));
});