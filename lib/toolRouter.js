// lib/toolRouter.js — 计算工具「我想 ___」意图路由器（人体工程学 + 行为心理学）
//
// 背景：/calculators 有 95 个工具 + 已有搜索框。搜索是「过滤」(要求用户【已知道】该搜什么词),
//   新手却卡在「我不知道该用哪个工具」。本模块补「决策」层：把自然语言意图
//   ("定头寸 / 我怕回撤 / 我回测了胜率是真 edge 吗 / 卖 Put…")路由到【最对的那个工具】。
//   与搜索互补：搜索 = 已知词过滤;路由 = 未知需求引导。
// 心理学 / 人体工程学依据(写进注释):
//   · 选择架构 / 助推 (Thaler & Sunstein)：把「95 选 1」收敛为「~10 个意图选 1」。
//   · 认知负荷 (人体工程学)：免去逐类浏览 95 张卡片。
//   · 承诺一致性 (Cialdini)：选一个意图 = 一次微承诺 → 直达对的工具。
// 诚实原则(守站点反幻觉)：why 只陈述该工具【真实用途】(取自 toolsIndex),绝不编造效果 / 收益 / 评分。
//
// 设计(对齐 lib/planMatch.js / lib/firstRun.js 约定)：纯函数、双语、SSR 安全、单一事实源(ROUTES);
//   toolId 必须 ∈ TOOLS(经 getTool 解析，未知 id 由守卫测试拦截);未知意图 → 回退首个意图;绝不抛错。

import { getTool } from "./toolsIndex.js";

// 意图 → 工具。toolId 必须真实存在于 TOOLS(守卫测试断言 getTool 不抛错)。
// label / why 双语;why 严格基于该工具真实用途(与 toolsIndex desc 一致)，无虚构数字。
export const ROUTES = [
  {
    id: "size",
    icon: "📏",
    toolId: "position-size",
    zh: {
      label: "定头寸大小 / 该下多少",
      why: "用风险预算 + 盈亏比算最优头寸——下单前最该先回答的一个问题。",
    },
    en: {
      label: "Size a position / how much to bet",
      why: "Compute the optimal position from risk budget and R:R — the question to answer before you trade.",
    },
  },
  {
    id: "fear",
    icon: "🛡️",
    toolId: "risk",
    zh: {
      label: "怕回撤 / 想知道风险",
      why: "风险仪表盘：最大回撤 / 持续 / 恢复 + VaR/CVaR + 六大绩效比率。",
    },
    en: {
      label: "Worried about drawdown / risk",
      why: "Risk dashboard: max drawdown, duration, recovery, VaR/CVaR and six performance ratios.",
    },
  },
  {
    id: "backtest",
    icon: "🎲",
    toolId: "winrate",
    zh: {
      label: "回测了，胜率是真 edge 吗",
      why: "胜率显著性：Wilson 置信区间 + 二项检验，判断是真 edge 还是抛硬币。",
    },
    en: {
      label: "Backtested — is the win rate a real edge",
      why: "Win-rate significance: Wilson CI + binomial test — real edge or a coin flip?",
    },
  },
  {
    id: "options",
    icon: "⚖️",
    toolId: "putseller",
    zh: {
      label: "卖 Put / 做期权",
      why: "卖 Put 专用：IV Rank、Greeks 摘要与风控建议。",
    },
    en: {
      label: "Selling puts / trading options",
      why: "Built for selling puts: IV Rank, a Greeks summary, and risk notes.",
    },
  },
  {
    id: "entry",
    icon: "🎯",
    toolId: "pivots",
    zh: {
      label: "找入场 / 支撑阻力",
      why: "枢轴点：经典 / 伍德 / 卡玛里拉 / 斐波那契四套支点 + 趋势判定。",
    },
    en: {
      label: "Find an entry / support & resistance",
      why: "Pivot points: classic / Woodie / Camarilla / Fibonacci levels plus a trend read.",
    },
  },
  {
    id: "trend",
    icon: "📈",
    toolId: "adx",
    zh: {
      label: "趋势强不强 / 动能",
      why: "ADX 趋势强度 + 方向，判断该顺势还是观望。",
    },
    en: {
      label: "Is the trend strong / momentum",
      why: "ADX trend strength and direction — follow the trend or stand aside.",
    },
  },
  {
    id: "retire",
    icon: "🎯",
    toolId: "fire",
    zh: {
      label: "何时能退休 / 攒够目标",
      why: "FIRE 目标 = 年支出 / 提取率;由储蓄率求达标年数。",
    },
    en: {
      label: "When can I retire / hit a goal",
      why: "FIRE target = expense / withdrawal rate; years to goal from a savings rate.",
    },
  },
  {
    id: "grow",
    icon: "📈",
    toolId: "compound",
    zh: {
      label: "复利 / 定投多久",
      why: "本金 + 每月定投按月复利,对比 DCA 与一次性,附 72 法则。",
    },
    en: {
      label: "Compounding / DCA over time",
      why: "Principal plus monthly DCA compounded; DCA vs lump sum, with the rule of 72.",
    },
  },
  {
    id: "crash",
    icon: "🌊",
    toolId: "stresstest",
    zh: {
      label: "崩盘会怎样 / 压力测试",
      why: "把组合放进 2008 / 2020 / 2022 情景,看总损失与资产贡献。",
    },
    en: {
      label: "What if a crash / stress test",
      why: "Run your portfolio through 2008 / 2020 / 2022 scenarios — total loss and per-asset contribution.",
    },
  },
  {
    id: "allocate",
    icon: "📊",
    toolId: "portfolio",
    zh: {
      label: "怎么配组合 / 权重",
      why: "组合优化器:5 种配权对比(夏普 / 波动 / 风险平价 / 有效前沿)。",
    },
    en: {
      label: "How to allocate a portfolio",
      why: "Portfolio optimizer: compare 5 weightings — Sharpe, vol, risk parity, efficient frontier.",
    },
  },
];

// 取某语言的意图列表(纯函数、SSR 安全)。未知 lang → 回退中文。
export function getRoutes(lang = "zh") {
  const L = lang === "en" ? "en" : "zh";
  return ROUTES.map((r) => ({
    id: r.id,
    icon: r.icon,
    toolId: r.toolId,
    label: r[L].label,
    why: r[L].why,
  }));
}

// 纯函数:意图 id → { toolId, toolHref, toolTitle, toolTitleEn, why, fallback }。
// 经 getTool 解析(单一事实源 = TOOLS);未知意图 → 回退首个意图(fallback=true);绝不抛错。
export function routeToIntent(intentId, lang = "zh") {
  const L = lang === "en" ? "en" : "zh";
  let r = ROUTES.find((x) => x.id === intentId);
  let fallback = false;
  if (!r) {
    r = ROUTES[0];
    fallback = true;
  }
  let tool;
  try {
    tool = getTool(r.toolId);
  } catch {
    // 安全网:若某 route 的 toolId 漂移(不该发生,有守卫测试拦截),整条回退首个意图,避免 why 与工具错配。
    r = ROUTES[0];
    fallback = true;
    tool = getTool(ROUTES[0].toolId);
  }
  return {
    toolId: tool.id,
    toolHref: tool.href,
    toolTitle: tool.title,
    toolTitleEn: tool.titleEn,
    why: r[L].why,
    fallback,
  };
}