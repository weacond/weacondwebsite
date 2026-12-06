import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDeck, buildModuleDeck, combineDecks, buildFullDeck, cardRelated, reorderAfterGrade, cardCluster, clusterColorIndex,
  loadProgress, serializeProgress, mergeDeckProgress,
  sessionQueue, applyGrade, sessionSummary, daysUntilDue,
  dayKey, normalizeHistory, recordPractice, practiceStreak, activityWindow, goalProgress,
  PROGRESS_KEY, PROGRESS_VERSION, DEFAULT_SESSION_LIMIT, DEFAULT_DAILY_GOAL,
} from "../lib/reviewDeck.js";
import { GLOSSARY, GLOSSARY_CATEGORIES } from "../lib/glossary.js";
import { LEARNING_PATH } from "../lib/learningPath.js";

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

// 词典卡徽章双语化（2026-12-07，§0{ppp}）：页面 EN 模式此前对全部词典卡回落
// 显示中文 category（80 张卡的既有行为）——buildDeck 现从 GLOSSARY_CATEGORIES
// 解析 categoryEn，徽章双语闭环。
test("§reviewDeck{deck} 类别徽章双语：categoryEn 全覆盖且对齐注册表", () => {
  const deck = buildDeck(GLOSSARY);
  for (const c of deck) {
    assert.ok(c.categoryEn, `${c.id} 卡应有 categoryEn（当前 ${JSON.stringify(c.categoryEn)}）`);
  }
  // 抽查：每类别至少一张卡，category/categoryEn 与 GLOSSARY_CATEGORIES 注册一致
  const seenCats = new Set();
  for (const c of deck) {
    const meta = Object.values(GLOSSARY_CATEGORIES).find((m) => m.label === c.category);
    assert.ok(meta, `${c.id} 的 category「${c.category}」应在注册表`);
    assert.equal(c.categoryEn, meta.labelEn, `${c.id} categoryEn 应对齐注册表`);
    seenCats.add(c.category);
  }
  for (const m of Object.values(GLOSSARY_CATEGORIES)) {
    assert.ok(seenCats.has(m.label), `类别「${m.label}」应有卡覆盖`);
  }
  // 未注册类别优雅降级：categoryEn 回落自身（不抛、不 undefined）
  const odd = buildDeck([{ id: "odd", term: "O", def: "o", category: "未注册类别" }]);
  assert.equal(odd[0].category, "未注册类别");
  assert.equal(odd[0].categoryEn, "", "未注册类别无 en → 空串（页面回落中文）");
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

// ── 留存层：history / streak / 热力图 / 每日目标 ──
const DAY = 86400000;
const TODAY_MS = Date.parse("2026-12-06T12:00:00Z");
const TODAY = "2026-12-06";

test("§reviewDeck{history} dayKey 确定性（UTC）+ normalizeHistory 丢非法", () => {
  assert.equal(dayKey(TODAY_MS), TODAY);
  assert.equal(dayKey(TODAY_MS - DAY), "2026-12-05");
  assert.equal(dayKey(null), "1970-01-01"); // 0 兜底，不抛
  const clean = normalizeHistory({
    "2026-12-06": 5, "2026-12-05": 2.7, "bad-key": 3, "2026-1-1": 1,
    "2026-12-04": -2, "2026-12-03": 0, "2026-12-02": "x",
  });
  assert.deepEqual(clean, { "2026-12-06": 5, "2026-12-05": 2 }); // floor；非法键/负/零/NaN 全丢
  assert.deepEqual(normalizeHistory(null), {});
  assert.deepEqual(normalizeHistory("x"), {});
});

test("§reviewDeck{history} recordPractice：不可变 + 同日累加", () => {
  const h0 = {};
  const h1 = recordPractice(h0, TODAY_MS);
  const h2 = recordPractice(h1, TODAY_MS);
  assert.deepEqual(h0, {}, "入参不可变");
  assert.equal(h1[TODAY], 1);
  assert.equal(h2[TODAY], 2);
});

test("§reviewDeck{streak} 连续段 + 宽限日 + 断签 + longest 独立", () => {
  // 三天连击（12-04/05/06），今天练过 → current=3
  const run3 = { "2026-12-04": 2, "2026-12-05": 3, "2026-12-06": 1 };
  const s1 = practiceStreak(run3, TODAY_MS);
  assert.equal(s1.current, 3);
  assert.equal(s1.longest, 3);
  assert.equal(s1.lastDay, TODAY);
  // 宽限：练到昨天（12-05）、今天（12-06）还没练 → current 仍 =3（当天结束才断）
  const grace = { "2026-12-03": 2, "2026-12-04": 3, "2026-12-05": 1 };
  const s2 = practiceStreak(grace, TODAY_MS);
  assert.equal(s2.current, 3);
  assert.equal(s2.longest, 3);
  // 未来日期数据（history 含「现在」之后的天）→ current=0（数据不一致，诚实归零）
  const s2b = practiceStreak(run3, TODAY_MS - DAY);
  assert.equal(s2b.current, 0);
  // 断签：最后练习是 3 天前 → current=0，但 longest 保留
  const s3 = practiceStreak(run3, TODAY_MS + 3 * DAY);
  assert.equal(s3.current, 0);
  assert.equal(s3.longest, 3);
  // 两段不连续：3 连击 + 孤立一天 → longest=3
  const broken = { ...run3, "2026-12-09": 1 };
  const s4 = practiceStreak(broken, Date.parse("2026-12-09T12:00:00Z"));
  assert.equal(s4.current, 1);
  assert.equal(s4.longest, 3);
  // 空 → 全 0
  const s5 = practiceStreak({}, TODAY_MS);
  assert.deepEqual(s5, { current: 0, longest: 0, lastDay: null });
});

test("§reviewDeck{activity} 热力图窗口：长度/升序/含今天/缺日补 0", () => {
  const w = activityWindow({ "2026-12-06": 4, "2026-11-20": 2 }, TODAY_MS, 28);
  assert.equal(w.length, 28);
  assert.equal(w[27].day, TODAY, "最后一格是今天");
  assert.equal(w[27].count, 4);
  assert.equal(w[w.findIndex((d) => d.day === "2026-11-20")].count, 2);
  assert.equal(w[0].count, 0, "窗口外补 0");
  for (let i = 1; i < w.length; i++) assert.ok(w[i].day > w[i - 1].day, "升序");
  assert.equal(activityWindow(null, TODAY_MS, 7).length, 7); // null 优雅
});

test("§reviewDeck{goal} 每日目标：计数/达成/remaining 钳 0/自定义目标", () => {
  assert.equal(DEFAULT_DAILY_GOAL, 10);
  const g1 = goalProgress({ [TODAY]: 3 }, TODAY_MS);
  assert.deepEqual(g1, { goal: 10, today: 3, remaining: 7, reached: false });
  const g2 = goalProgress({ [TODAY]: 12 }, TODAY_MS);
  assert.equal(g2.remaining, 0, "超额钳 0 不为负");
  assert.equal(g2.reached, true);
  const g3 = goalProgress({}, TODAY_MS, 5);
  assert.equal(g3.goal, 5);
  assert.equal(g3.today, 0);
  assert.equal(g3.reached, false);
});

test("§reviewDeck{progress} history 向后兼容：旧数据无 history → 卡进度不丢", () => {
  const oldData = JSON.stringify({ version: PROGRESS_VERSION, cards: { sharpe: { ef: 2.5, reps: 2, interval: 6, dueMs: TODAY_MS } } });
  const loaded = loadProgress(oldData, TODAY_MS);
  assert.deepEqual(loaded.history, {}, "旧数据 → 空 history");
  assert.equal(loaded.cards.sharpe.ef, 2.5, "卡进度完整保留");
  // 往返：serialize(cards, history) → load 一致
  const json = serializeProgress({ sharpe: loaded.cards.sharpe }, { [TODAY]: 7 });
  const back = loadProgress(json, TODAY_MS);
  assert.equal(back.history[TODAY], 7);
  assert.equal(back.cards.sharpe.reps, 2);
});

// ── 卡源扩展：学习路径模块卡 ──

test("§reviewDeck{related} 词典卡携带 related（仅站内路径）+ cardRelated 归一", () => {
  const deck = buildDeck();
  const withRelated = deck.filter((c) => c.related);
  assert.ok(withRelated.length >= 50, `词典应多数带 related（当前 ${withRelated.length}）`);
  for (const c of withRelated) assert.ok(c.related.startsWith("/"), "站内路径");
  // cardRelated 归一 + 防外站/非法
  assert.deepEqual(cardRelated({ related: "/risk" }), { href: "/risk" });
  assert.equal(cardRelated({ related: "https://evil.example" }), null, "外站丢弃");
  assert.equal(cardRelated({ related: 42 }), null);
  assert.equal(cardRelated(null), null);
  // 真实卡：词典卡走 related、模块卡走 tool，两者必有其一或皆空（诚实）
  const full = buildFullDeck();
  for (const c of full) {
    const rel = cardRelated(c);
    assert.ok(c.tool || rel || !c.related, "站内链接形状一致");
  }
});

test("§reviewDeck{moduleDeck} 学习路径 → 卡：lp: 前缀、双语、tool 附带、防重防非法", () => {
  const deck = buildModuleDeck();
  assert.equal(deck.length, LEARNING_PATH.length, "全量模块都有卡");
  const ids = deck.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, "id 唯一");
  for (const c of deck) {
    assert.ok(c.id.startsWith("lp:"), "lp: 前缀与词典卡隔离");
    assert.ok(c.term && c.termEn && c.def, "双语内容非空");
    assert.ok(c.category, "分类=等级标签");
    assert.ok(!c.tool || c.tool.startsWith("/"), "tool 是站内路径");
  }
  // 防重/防非法
  const dup = buildModuleDeck([LEARNING_PATH[0], LEARNING_PATH[0], null, { title: "no-id" }]);
  assert.equal(dup.length, 1);
  assert.deepEqual(buildModuleDeck(null), []);
});

test("§reviewDeck{combine} combineDecks：id 去重先见先得 + 非法条目跳过", () => {
  const a = [{ id: "x", term: "X1" }, { id: "y", term: "Y" }];
  const b = [{ id: "x", term: "X2" }, { id: "z", term: "Z" }, null, { term: "no-id" }];
  const merged = combineDecks(a, b);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].term, "X1", "先见先得");
  assert.deepEqual(merged.map((c) => c.id), ["x", "y", "z"], "保序");
  assert.deepEqual(combineDecks(null, undefined, []), []);
});

test("§reviewDeck{fullDeck} 全量堆 = 词典 + 模块，无 id 冲突，模块进度独立", () => {
  const full = buildFullDeck();
  const glossaryIds = new Set(buildDeck().map((c) => c.id));
  assert.ok(full.length > glossaryIds.size, "全量 > 词典（模块卡已并入）");
  const ids = full.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, "合并后仍无重复");
  // 模块卡进度与词典卡进度互不干扰（lp: 前缀隔离）
  const merged = mergeDeckProgress(full, { version: PROGRESS_VERSION, cards: { ["lp:" + LEARNING_PATH[0].id]: { ef: 2.5, reps: 3, interval: 30, dueMs: TODAY_MS + 30 * 86400000 } } }, TODAY_MS);
  const moduleCard = merged.find((c) => c.id.startsWith("lp:"));
  assert.equal(moduleCard.mastered, true, "模块卡进度生效");
  const glossaryCard = merged.find((c) => !c.id.startsWith("lp:"));
  assert.equal(glossaryCard.reps, 0, "词典卡不受影响");
});

test("§reviewDeck{interleave} reorderAfterGrade：同簇提前、簇内保 due 序、异簇跟随", () => {
  // 构造队列：a(簇/risk) b(簇/iv) c(簇/risk) d(簇/iv) e(无键)
  const queue = [
    { id: "b", related: "/iv" },
    { id: "a", related: "/risk" },
    { id: "d", tool: "/iv" },
    { id: "c", related: "/risk" },
    { id: "e" },
  ];
  // 刚评 a（簇 /risk）→ c 提前到队首，b/d/e 保序跟随
  const out = reorderAfterGrade(queue, { id: "a", related: "/risk" });
  assert.deepEqual(out, ["c", "b", "d", "e"], "同簇最前 + 稳定保序");
  // 模块卡 tool 与词典卡 related 共享命名空间：刚评 d（tool=/iv）→ b 提前
  const out2 = reorderAfterGrade(queue, { id: "x", tool: "/iv" });
  assert.deepEqual(out2, ["b", "d", "a", "c", "e"], "跨卡型同簇");
  // 无键刚评卡：自身仍被防御剔除；剩余无键卡原样保序（不抛）
  assert.deepEqual(reorderAfterGrade(queue, { id: "e" }), ["b", "a", "d", "c"], "自身剔除与簇键无关");
  assert.deepEqual(reorderAfterGrade([{ id: "x" }, { id: "y" }], { id: "z", related: "/risk" }), ["x", "y"], "无键剩余保序");
  assert.deepEqual(reorderAfterGrade([], { id: "a", related: "/risk" }), []);
  assert.deepEqual(reorderAfterGrade(null, null), []);
  // 入参不可变
  const snapshot = JSON.stringify(queue);
  reorderAfterGrade(queue, { id: "a", related: "/risk" });
  assert.equal(JSON.stringify(queue), snapshot);
});

test("§reviewDeck{interleave} 真实卡堆集成：评完 risk 概念卡后同簇卡进前列", () => {
  const full = mergeDeckProgress(buildFullDeck(), { version: PROGRESS_VERSION, cards: {} }, TODAY_MS);
  const byId = new Map(full.map((c) => [c.id, c]));
  // 找一个带 related 的真实词典卡
  const graded = full.find((c) => c.related && !c.id.startsWith("lp:"));
  assert.ok(graded, "词典应至少一张带 related");
  // 同簇卡 = 同 related 的另一张；others 必须排除【所有】同簇卡（不止第一张）
  const sameCluster = full.find((c) => c.id !== graded.id && c.related === graded.related && !c.id.startsWith("lp:"));
  const others = full.filter((c) => c.id !== graded.id && c.related !== graded.related).slice(0, 2);
  const queue = [others[0], sameCluster, others[1]].filter(Boolean);
  const out = reorderAfterGrade(queue, graded);
  assert.ok(sameCluster, "同簇卡应存在（词典多数概念共享工具页）");
  assert.equal(out[0], sameCluster.id, "同簇卡被提到队首");
  assert.equal(out.length, queue.length, "不丢卡");
  assert.ok(new Set(out).size === out.length, "无重复");
  assert.ok(byId.size === full.length);
  // 防御：刚评卡自身混入队列 → 被排除
  const withSelf = reorderAfterGrade([graded, sameCluster, others[0]], graded);
  assert.ok(!withSelf.includes(graded.id), "自身被剔除");
  assert.equal(withSelf[0], sameCluster.id);
});

test("§reviewDeck{clusterViz} clusterColorIndex：确定性/值域/无簇 -1/非法 size", () => {
  // 确定性：同键恒同色（多次调用 + 不同 size 下稳定相对序）
  const a1 = clusterColorIndex("/risk", 6);
  const a2 = clusterColorIndex("/risk", 6);
  assert.equal(a1, a2, "同键恒同色");
  assert.ok(a1 >= 0 && a1 < 6, "值域 [0, size)");
  // 无簇 → -1（页面渲染中性灰）
  assert.equal(clusterColorIndex(null), -1);
  assert.equal(clusterColorIndex(""), -1);
  assert.equal(clusterColorIndex(42), -1);
  assert.equal(clusterColorIndex(undefined), -1);
  // 非法 size → 6 兜底
  assert.equal(clusterColorIndex("/risk", 0), a1);
  assert.equal(clusterColorIndex("/risk", -3), a1);
  assert.equal(clusterColorIndex("/risk", null), a1);
  // 分布 sanity：20 个不同键应散布到多个色位（不塌缩到单色）
  const keys = Array.from({ length: 20 }, (_, i) => `/tool-${i}`);
  const idxs = new Set(keys.map((k) => clusterColorIndex(k, 6)));
  assert.ok(idxs.size >= 3, `20 键应散布多色（当前 ${idxs.size}）`);
});

test("§reviewDeck{clusterViz} cardCluster：词典卡=related、模块卡=tool、非法=null、喂色索引全链路", () => {
  const glossary = buildDeck();
  const modules = buildModuleDeck();
  // 词典卡：簇键 = related（站内路径）
  const g = glossary.find((c) => c.related);
  assert.equal(cardCluster(g), g.related);
  // 模块卡：簇键 = tool
  const m = modules.find((c) => c.tool);
  assert.equal(cardCluster(m), m.tool);
  // 非法输入 → null（不抛）
  assert.equal(cardCluster(null), null);
  assert.equal(cardCluster({}), null);
  assert.equal(cardCluster({ tool: "https://evil.example" }), null, "外站不成簇");
  assert.equal(cardCluster({ related: 42 }), null);
  // 全链路：真实卡堆每张卡的簇键喂 clusterColorIndex → 有簇必得有效色位
  const full = buildFullDeck();
  let clustered = 0;
  for (const c of full) {
    const k = cardCluster(c);
    if (k) {
      const ci = clusterColorIndex(k, 6);
      assert.ok(ci >= 0 && ci < 6, `簇 ${k} 色位有效`);
      clustered += 1;
    }
  }
  assert.ok(clustered >= full.length * 0.9, `多数卡应有簇（${clustered}/${full.length}）`);
});