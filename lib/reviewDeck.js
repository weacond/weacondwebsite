// lib/reviewDeck.js — 间隔重复复习引擎（纯函数、零依赖、SSR 安全）。
//
// 把词典概念（GLOSSARY）变成 SM-2 复习卡堆：deck 内容来自词典（双语），
// 进度状态来自调用方（页面用 localStorage 持久化，本地优先、无后端）。
// 调度数学全部委托 lib/mastery.js（单一事实源）；本模块只做「组堆 + 合并 + 队列」。
//
// 诚实原则（继承 §5 约定）：损坏/非法输入 → 优雅降级（空进度），绝不抛；
// 版本不匹配的旧进度 → 丢弃并提示（不猜语义）。

import { GLOSSARY } from "./glossary.js";
import { newCard, normalizeCard, scheduleCard, dueCards, masteryScore, nextDue, DAY_MS } from "./mastery.js";

export const PROGRESS_KEY = "weacond.review.v1"; // localStorage 键（带版本）
export const PROGRESS_VERSION = 1;
export const DEFAULT_SESSION_LIMIT = 12; // 单轮复习上限（防首次 76 张糊脸）

// 组堆：词典 → 卡内容（id/term/def 双语/category）。确定性顺序 = GLOSSARY 原序。
export function buildDeck(glossary = GLOSSARY) {
  const list = Array.isArray(glossary) ? glossary : [];
  const seen = new Set();
  const deck = [];
  for (const g of list) {
    if (!g || typeof g.id !== "string" || !g.id || seen.has(g.id)) continue; // 防重/防非法
    seen.add(g.id);
    deck.push({
      id: g.id,
      term: g.term || g.id,
      termEn: g.termEn || g.term || g.id,
      def: g.def || "",
      defEn: g.defEn || g.def || "",
      category: g.category || "",
    });
  }
  return deck;
}

// 解析 localStorage 原始串 → { version, cards }。null/坏 JSON/版本不符 → 空进度（优雅）。
export function loadProgress(raw, nowMs = 0) {
  const empty = { version: PROGRESS_VERSION, cards: {} };
  if (raw == null || raw === "") return empty;
  let parsed;
  try {
    parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return empty;
  }
  if (!parsed || typeof parsed !== "object" || parsed.version !== PROGRESS_VERSION) return empty;
  const cards = parsed.cards && typeof parsed.cards === "object" ? parsed.cards : {};
  const normalized = {};
  for (const [id, state] of Object.entries(cards)) {
    if (typeof id !== "string" || !id) continue;
    normalized[id] = { ...normalizeCard(state), id };
  }
  return { version: PROGRESS_VERSION, cards: normalized };
}

// 序列化进度（页面持久化用）。cards: {id: cardState} → JSON 字符串。
export function serializeProgress(cards) {
  const safe = cards && typeof cards === "object" ? cards : {};
  return JSON.stringify({ version: PROGRESS_VERSION, cards: safe });
}

// deck + 进度 → 完整卡数组（内容字段 + SM-2 状态字段）。无进度的卡 = newCard（立即到期）。
export function mergeDeckProgress(deck, progress, nowMs = 0) {
  const states = progress && progress.cards && typeof progress.cards === "object" ? progress.cards : {};
  return (Array.isArray(deck) ? deck : []).map((entry) => {
    const id = entry && entry.id ? String(entry.id) : null;
    const state = id && states[id] ? { ...normalizeCard(states[id]), id } : { ...newCard(nowMs), id };
    return { ...entry, ...state };
  });
}

// 会话队列：到期卡按 dueMs 升序（从未复习 dueMs=null 视为现在到期），截断到 limit。
export function sessionQueue(cards, nowMs = 0, limit = DEFAULT_SESSION_LIMIT) {
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_SESSION_LIMIT;
  const due = dueCards(cards, now);
  due.sort((a, b) => {
    const da = a.dueMs == null ? now : a.dueMs;
    const db = b.dueMs == null ? now : b.dueMs;
    return da - db;
  });
  return due.slice(0, cap);
}

// 应用一次评分：返回新卡数组（不可变）+ 该卡新状态。quality 0–5 由 mastery 钳制。
export function applyGrade(cards, id, quality, nowMs = 0) {
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  const arr = Array.isArray(cards) ? cards : [];
  let updated = null;
  const next = arr.map((c) => {
    if (!c || String(c.id) !== String(id)) return c;
    updated = { ...scheduleCard(c, quality, now), id: c.id };
    return updated;
  });
  return { cards: next, updated };
}

// 会话/全局摘要：总数、到期数、掌握数、掌握率、下次到期时刻。
export function sessionSummary(cards, nowMs = 0) {
  const arr = Array.isArray(cards) ? cards : [];
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  return {
    total: arr.length,
    due: dueCards(arr, now).length,
    mastered: arr.filter((c) => normalizeCard(c).mastered).length,
    score: masteryScore(arr),
    nextDueMs: nextDue(arr, now),
  };
}

// 距下次复习的天数（UI 提示用）；无卡 → null。负数=已过期（钳 0 由调用方决定）。
export function daysUntilDue(cards, nowMs = 0) {
  const nd = nextDue(Array.isArray(cards) ? cards : [], Number.isFinite(nowMs) ? nowMs : 0);
  if (nd == null) return null;
  return Math.round((nd - (Number.isFinite(nowMs) ? nowMs : 0)) / DAY_MS);
}