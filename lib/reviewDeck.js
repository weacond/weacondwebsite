// lib/reviewDeck.js — 间隔重复复习引擎（纯函数、零依赖、SSR 安全）。
//
// 把词典概念（GLOSSARY）变成 SM-2 复习卡堆：deck 内容来自词典（双语），
// 进度状态来自调用方（页面用 localStorage 持久化，本地优先、无后端）。
// 调度数学全部委托 lib/mastery.js（单一事实源）；本模块只做「组堆 + 合并 + 队列」。
//
// 诚实原则（继承 §5 约定）：损坏/非法输入 → 优雅降级（空进度），绝不抛；
// 版本不匹配的旧进度 → 丢弃并提示（不猜语义）。

import { GLOSSARY, GLOSSARY_CATEGORIES } from "./glossary.js";
import { LEARNING_PATH, LEVELS } from "./learningPath.js";
import { newCard, normalizeCard, scheduleCard, dueCards, masteryScore, nextDue, DAY_MS } from "./mastery.js";

export const PROGRESS_KEY = "weacond.review.v1"; // localStorage 键（带版本）
export const PROGRESS_VERSION = 1;
export const DEFAULT_SESSION_LIMIT = 12; // 单轮复习上限（防首次全量 105 张糊脸；全量走 fullDeck）

// 组堆：词典 → 卡内容（id/term/def 双语/category/categoryEn/related）。确定性顺序 = GLOSSARY 原序。
export function buildDeck(glossary = GLOSSARY) {
  const list = Array.isArray(glossary) ? glossary : [];
  const seen = new Set();
  const deck = [];
  for (const g of list) {
    if (!g || typeof g.id !== "string" || !g.id || seen.has(g.id)) continue; // 防重/防非法
    seen.add(g.id);
    const catMeta = GLOSSARY_CATEGORIES[g.category] || null; // 类别双语（未注册类别 → null）
    deck.push({
      id: g.id,
      term: g.term || g.id,
      termEn: g.termEn || g.term || g.id,
      def: g.def || "",
      defEn: g.defEn || g.def || "",
      category: catMeta ? catMeta.label : g.category || "",
      categoryEn: catMeta ? catMeta.labelEn : g.categoryEn || "",
      related: typeof g.related === "string" && g.related.startsWith("/") ? g.related : null, // 仅站内路径（防外站注入）
    });
  }
  return deck;
}

// 卡片互链：词典卡的 related（站内工具路径）→ { href, label } 或 null。
// 模块卡用 tool（§0{hhh}）；两者在页面统一为「深入实践」入口。
export function cardRelated(card) {
  const href = card && typeof card.related === "string" && card.related.startsWith("/") ? card.related : null;
  return href ? { href } : null;
}

// 簇键：词典卡 related 与模块卡 tool 共享同一命名空间（都是站内工具路径），
// 同一工具页的概念卡/模块卡天然同簇（如 "/risk"）。无键 → null（不参与聚簇）。
function clusterKey(card) {
  if (!card) return null;
  const t = typeof card.tool === "string" && card.tool.startsWith("/") ? card.tool : null;
  const r = typeof card.related === "string" && card.related.startsWith("/") ? card.related : null;
  return t || r || null;
}

// 公开簇键（可视化用）：卡 → 簇标识（站内工具路径）或 null。
export function cardCluster(card) {
  return clusterKey(card);
}

// 确定性色索引：同一簇键恒映射到同一色位（charCode 累加哈希，无随机、SSR/CSR 一致）。
// 页面按 size 取调色板；size 非法 → 6。
export function clusterColorIndex(key, size = 6) {
  if (typeof key !== "string" || !key) return -1; // 无簇 → -1（页面渲染中性色）
  const n = Number.isFinite(size) && size > 0 ? Math.floor(size) : 6;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h % n;
}

// 评完一张后重排剩余队列：与刚评卡同簇的卡提前（稳定，簇内保 due 序），
// 其余卡保序跟随。interleaving：关联概念连续复习，迁移更好。
// 返回新的 id 序列（不可变；无键/空队列 → 原样保序）。
// 防御：刚评卡自身若混入剩余队列（调用方漏剔）也一并排除——语义自洽。
export function reorderAfterGrade(remaining, gradedCard) {
  const gradedId = gradedCard && gradedCard.id != null ? String(gradedCard.id) : null;
  const list = (Array.isArray(remaining) ? remaining : []).filter((c) => c && String(c.id) !== gradedId);
  const k = clusterKey(gradedCard);
  if (!k || list.length === 0) return list.map((c) => String(c.id));
  const matched = [];
  const rest = [];
  for (const c of list) {
    if (clusterKey(c) === k) matched.push(c);
    else rest.push(c);
  }
  return [...matched, ...rest].map((c) => String(c.id));
}

// 组堆：学习路径模块 → 卡（id 加 `lp:` 前缀与词典卡隔离；进度按 id 独立存储）。
// 内容字段对齐 buildDeck（term/termEn/def/defEn/category）；tool 附带跳转 href。
export function buildModuleDeck(modules = LEARNING_PATH) {
  const list = Array.isArray(modules) ? modules : [];
  const seen = new Set();
  const deck = [];
  for (const m of list) {
    if (!m || typeof m.id !== "string" || !m.id || seen.has(m.id)) continue; // 防重/防非法
    seen.add(m.id);
    deck.push({
      id: `lp:${m.id}`,
      term: m.title || m.id,
      termEn: m.titleEn || m.title || m.id,
      def: m.desc || "",
      defEn: m.descEn || m.desc || "",
      category: m.level in LEVELS ? LEVELS[m.level].label : "学习", // 等级中文标签作分类
      categoryEn: m.level in LEVELS ? LEVELS[m.level].labelEn : "Learning",
      tool: m.tool || null,
    });
  }
  return deck;
}

// 合并多套卡堆（词典 + 学习路径），按 id 去重（先见先得）。顺序 = 入参顺序。
export function combineDecks(...decks) {
  const seen = new Set();
  const out = [];
  for (const deck of decks) {
    for (const entry of Array.isArray(deck) ? deck : []) {
      const id = entry && entry.id ? String(entry.id) : null;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(entry);
    }
  }
  return out;
}

// 默认全量卡堆：词典卡 + 学习路径模块卡（页面用）。
export function buildFullDeck(glossary = GLOSSARY, modules = LEARNING_PATH) {
  return combineDecks(buildDeck(glossary), buildModuleDeck(modules));
}

// 解析 localStorage 原始串 → { version, cards, history }。null/坏 JSON/版本不符 → 空进度（优雅）。
// 向后兼容：旧数据无 history 字段 → {}（不丢卡进度）。
export function loadProgress(raw, _nowMs = 0) {
  const empty = { version: PROGRESS_VERSION, cards: {}, history: {} };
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
  return { version: PROGRESS_VERSION, cards: normalized, history: normalizeHistory(parsed.history) };
}

// 序列化进度（页面持久化用）。cards: {id: cardState} + history: {day: count} → JSON 字符串。
export function serializeProgress(cards, history = {}) {
  const safe = cards && typeof cards === "object" ? cards : {};
  return JSON.stringify({ version: PROGRESS_VERSION, cards: safe, history: normalizeHistory(history) });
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

// ── 留存层：练习史 / 连续打卡 streak / 每日目标（纯函数，向后兼容 v1 进度）──
//
// history 形态：{ "YYYY-MM-DD"(UTC): count }。旧进度无 history → 视为 {}（loadProgress 兼容）。
// 诚实原则：非法键/负数丢弃；streak 只在「今天或昨天练过」时存活（隔日断签）。

export const DEFAULT_DAILY_GOAL = 10; // 每日目标张数（经验值，可调）

// Date → UTC "YYYY-MM-DD"（确定性日键，避免时区漂移；SSR/CSR 一致）。
export function dayKey(ms) {
  const n = Number.isFinite(ms) ? ms : 0;
  return new Date(n).toISOString().slice(0, 10);
}

// 解析 history 原始值 → 干净 {day: count}。非法条目丢弃，绝不抛。
export function normalizeHistory(raw) {
  if (!raw || typeof raw !== "object") return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) clean[k] = Math.floor(n);
  }
  return clean;
}

// 记一次练习：不可变，返回新 history（当日 +1）。
export function recordPractice(history, nowMs = 0) {
  const h = normalizeHistory(history);
  const key = dayKey(nowMs);
  h[key] = (h[key] || 0) + 1;
  return h;
}

// streak：current（从今天/昨天往回数连续天数）+ longest（历史最长）。
// 昨天练过今天还没练 → current 仍算存活（grace：到当天结束才断）。
export function practiceStreak(history, nowMs = 0) {
  const h = normalizeHistory(history);
  const days = Object.keys(h).sort();
  if (days.length === 0) return { current: 0, longest: 0, lastDay: null };
  const today = dayKey(nowMs);
  const yesterday = dayKey((Number.isFinite(nowMs) ? nowMs : 0) - DAY_MS);
  const lastDay = days[days.length - 1];
  // 遍历算 longest（日期升序，相邻连续 +1）
  let longest = 1;
  let run = 1;
  for (let i = 1; i < days.length; i++) {
    const prev = Date.parse(days[i - 1] + "T00:00:00Z");
    const cur = Date.parse(days[i] + "T00:00:00Z");
    run = cur - prev === DAY_MS ? run + 1 : 1;
    if (run > longest) longest = run;
  }
  // current：从 lastDay 往回走；lastDay 必须是今天或昨天才存活。
  let current = 0;
  if (lastDay === today || lastDay === yesterday) {
    current = 1;
    let cursor = Date.parse(lastDay + "T00:00:00Z") - DAY_MS;
    const set = new Set(days);
    while (set.has(new Date(cursor).toISOString().slice(0, 10))) {
      current += 1;
      cursor -= DAY_MS;
    }
  }
  return { current, longest, lastDay };
}

// 热力图数据：最近 N 天（默认 28=4 周）的 {day, count} 升序数组（缺日补 0）。
export function activityWindow(history, nowMs = 0, days = 28) {
  const h = normalizeHistory(history);
  const n = Number.isFinite(days) && days > 0 ? Math.floor(days) : 28;
  const base = Date.parse(dayKey(nowMs) + "T00:00:00Z");
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const key = new Date(base - i * DAY_MS).toISOString().slice(0, 10);
    out.push({ day: key, count: h[key] || 0 });
  }
  return out;
}

// 每日目标进度：{goal, today, remaining, reached}。
export function goalProgress(history, nowMs = 0, goal = DEFAULT_DAILY_GOAL) {
  const h = normalizeHistory(history);
  const g = Number.isFinite(goal) && goal > 0 ? Math.floor(goal) : DEFAULT_DAILY_GOAL;
  const today = h[dayKey(nowMs)] || 0;
  return { goal: g, today, remaining: Math.max(0, g - today), reached: today >= g };
}