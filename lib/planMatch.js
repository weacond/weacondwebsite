// lib/planMatch.js — 定价页「找到适合你的计划」决策辅助（人体工程学 + 行为心理学）
//
// 背景：pricing.js 有 5 档(Free/Basic/PutSeller/ProQuant/Enterprise)，5 档 = 选择过载
//   (Shepperd 2002「选择悖论」：选项越多，放弃/放弃率越高、转化越低；高转化范式是「引导」而非「平铺」)。
// 本模块把「从 5 选 1」收敛为「按目标匹配 1 档」：
//   · 选择架构 / 助推 (Thaler & Sunstein)：把开放选择重构为「回答一个问题」。
//   · 认知负荷 (人体工程学)：免去逐档扫描 5 张特性表。
//   · 承诺一致性 (Cialdini)：选一个目标即一次微承诺 → 提升转化。
//
// 诚实原则(守站点「反幻觉：不编造收益/评分」)：rationale 只陈述该档【真实包含】的能力
//   (取自 pricing.js 各档 features)，绝不出现虚构数字 / 社会证明 / 评分。
//
// 设计(对齐 lib/firstRun.js 约定)：纯函数、双语、SSR 安全(不触 window/localStorage)、
//   单一事实源(MATCH_QUESTIONS)、绝不抛错、可单测。

// 目标 → 推荐档。planKey 必须 ∈ pricing.js 的 5 档 key：free/basic/putseller/proquant/enterprise。
// label/rationale 双语；rationale 严格基于该档真实特性，无虚构数字。
export const MATCH_QUESTIONS = [
  {
    id: "learn",
    icon: "🌱",
    planKey: "basic",
    zh: {
      label: "刚入门 / 想学投资",
      rationale: "Basic 含任务体系与每月电子书，适合从零建立习惯——成本最低、可随时取消。",
    },
    en: {
      label: "Just starting / want to learn",
      rationale:
        "Basic includes the task system and a monthly ebook — build the habit from zero at the lowest cost, cancel anytime.",
    },
  },
  {
    id: "options",
    icon: "⚖️",
    planKey: "putseller",
    zh: {
      label: "做期权 / 卖 Put 收租",
      rationale: "PutSeller 档含 IV Rank、Greeks 摘要与风控建议，专为卖 Put 设计。",
    },
    en: {
      label: "Trade options / sell puts",
      rationale:
        "PutSeller includes IV Rank, a Greeks summary and risk notes — built for selling puts.",
    },
  },
  {
    id: "quant",
    icon: "📈",
    planKey: "proquant",
    zh: {
      label: "要回测 / 量化 / 跑策略",
      rationale: "ProQuant 含回测引擎、模拟盘、实时信号与 API——量化研发全套。",
    },
    en: {
      label: "Backtest / quant / run strategies",
      rationale:
        "ProQuant includes the backtest engine, paper trading, real-time signals and the API — the full quant toolkit.",
    },
  },
  {
    id: "team",
    icon: "🏢",
    planKey: "enterprise",
    zh: {
      label: "机构 / 团队 / 白标",
      rationale: "Enterprise 含白标、专属经理、SLA 与私有化部署，按需报价。",
    },
    en: {
      label: "Firm / team / white-label",
      rationale:
        "Enterprise includes white-label, a dedicated manager, SLA and self-hosting — quoted on request.",
    },
  },
  {
    id: "free",
    icon: "👀",
    planKey: "free",
    zh: {
      label: "只想看看 / 预算为零",
      rationale: "免费版含每日信号与 3 天高级体验，无需付款即可开始。",
    },
    en: {
      label: "Just looking / zero budget",
      rationale:
        "Free includes daily signals and a 3-day trial of premium — start without paying.",
    },
  },
];

// 合法 planKey 集合(与 pricing.js 的 5 档一致；守卫防漂移)。
export const VALID_PLAN_KEYS = new Set([
  "free",
  "basic",
  "putseller",
  "proquant",
  "enterprise",
]);

// 取某语言的问题列表(纯函数、SSR 安全)。未知 lang → 回退中文。
export function getMatchQuestions(lang = "zh") {
  const L = lang === "en" ? "en" : "zh";
  return MATCH_QUESTIONS.map((q) => ({
    id: q.id,
    icon: q.icon,
    planKey: q.planKey,
    label: q[L].label,
    rationale: q[L].rationale,
  }));
}

// 纯函数：目标 id → { planKey, rationale, fallback }；未知 id → 回退「最推荐」档(PutSeller，
// 与 pricing.js 的「最推荐」徽标一致，避免悬空)，fallback=true；绝不抛错。
export function recommendPlan(goalId, lang = "zh") {
  const L = lang === "en" ? "en" : "zh";
  const q = MATCH_QUESTIONS.find((x) => x.id === goalId);
  if (!q) {
    const fb =
      MATCH_QUESTIONS.find((x) => x.planKey === "putseller") ||
      MATCH_QUESTIONS[0];
    return { planKey: fb.planKey, rationale: fb[L].rationale, fallback: true };
  }
  return { planKey: q.planKey, rationale: q[L].rationale, fallback: false };
}