// lib/firstRun.js — 新手引导 / 首访定向（手册 §7「完美的引导新手的系统」/ §1 引流层）
//
// 背景：Weacond 是 100+ 页产品，新访客最大摩擦是「不知从哪开始 / 这是给我吗 / 有风险吗 / 要钱吗」。
// 仪表盘已有「登录后 3 天任务」系统；本模块补足其缺口——面向「还没开始的新访客」，
// 给出 3 步、单一 CTA、可跳过、降焦虑（免费 / 无需卡 / 随时退 / 模拟盘不碰真金白银）。
//
// 设计：纯函数、双语、SSR 安全（服务端不触 localStorage）、可单测。
//   · 步骤/文案单一事实源 = ORIENTATION_STEPS；组件与测试都读它，避免脱节。
//   · 存储门控经可注入的 storage 抽象（客户端传 window.localStorage；测试传 mock）。
//   · 服务端 / 无 storage → 视为「未看过」（首访展示），绝不抛错。

// 3 步：对齐手册 §7「3 天任务」旅程，但面向新访客、不重复仪表盘的已登录任务。
export const ORIENTATION_STORAGE_KEY = "weacond_orientation_seen_v1";

export const ORIENTATION_STEPS = [
  {
    icon: "📊",
    href: "/signals",
    zh: { title: "看今日信号", body: "打开「信号」页，读一张 SignalCard：评分 + 理由 + 来源，全部可解释。" },
    en: { title: "See today's signals", body: "Open Signals and read one SignalCard: score + reason + source, fully explainable." },
  },
  {
    icon: "🎓",
    href: "/learning",
    zh: { title: "3 分钟看懂", body: "走一段学习路径，学会读信号与风险——不强制、随时可跳过。" },
    en: { title: "Learn in 3 minutes", body: "Follow a short learning path to read signals and risk — optional, skippable." },
  },
  {
    icon: "🧪",
    href: "/paper",
    zh: { title: "用虚拟资金试一次", body: "在模拟盘用 100% 虚拟资金试一笔——不碰真金白银、可撤销、随时退。" },
    en: { title: "Practice with virtual funds", body: "Paper-trade once with 100% virtual funds — no real money, reversible, cancel anytime." },
  },
];

// 存储门控：注入 storage；缺省 / 异常 → 安全默认（未看过 / 不写），绝不抛错。
export function isOrientationSeen(storage) {
  if (!storage || typeof storage.getItem !== "function") return false;
  try {
    return String(storage.getItem(ORIENTATION_STORAGE_KEY) ?? "") === "1";
  } catch {
    return false;
  }
}

export function markOrientationSeen(storage) {
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    storage.setItem(ORIENTATION_STORAGE_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

// 组装首访引导视图模型（双语）；所有 href 均为站内路径。
export function getOrientation(lang) {
  const en = lang === "en";
  return {
    title: en ? "New here? Start in 3 steps" : "第一次来？3 步开始",
    subtitle: en
      ? "Three small steps to your first confident move."
      : "三个小步骤，走到你的第一个有把握的动作。",
    steps: ORIENTATION_STEPS.map((s) => ({
      icon: s.icon,
      href: s.href,
      title: en ? s.en.title : s.zh.title,
      body: en ? s.en.body : s.zh.body,
    })),
    primaryCta: en
      ? { label: "Start free trial", href: "/pricing" }
      : { label: "开始 3 天免费体验", href: "/pricing" },
    dismiss: en ? "Don't show again" : "不再提示",
    // 降焦虑：一句安心话（免费 / 无需卡 / 随时退 / 模拟盘不碰真金白银）
    reassurance: en
      ? "Free · No card required · Cancel anytime · Paper trading uses no real money"
      : "免费 · 无需信用卡 · 随时取消 · 模拟盘不碰真金白银",
  };
}

// ── 意图层（§0r）：「你为何而来?」个性化入口（手册 §7 引导 + 行为心理学·承诺一致性 / 选择架构）──
// 把「新访客不知从哪开始」收敛为「选一个意图 → 直达价值动作」。
// 设计原则：价值优先（默认首个动作给【价值】而非【销售】：信号/试盘优先于定价）、
//   单一事实源(ONBOARDING_INTENTS)、href 均为【已存在】站内页、why 只陈述真实用途（绝不编造）、
//   纯函数 + SSR 安全 + 可单测（对齐 lib/planMatch.js / lib/toolRouter.js 模式）。
// 目标路由已核实存在：/learning /signals /backtest /copilot /pricing。
export const ONBOARDING_INTENTS = [
  {
    id: "learn",
    icon: "🎓",
    href: "/learning",
    zh: { label: "我是新手，想学", why: "走一段 3 分钟学习路径，从零看懂信号与风险。" },
    en: { label: "I'm new — I want to learn", why: "A 3-minute learning path to read signals and risk from zero." },
  },
  {
    id: "act",
    icon: "📊",
    href: "/signals",
    zh: { label: "我想看市场、做决策", why: "打开信号页，读今日评分 + 理由 + 来源，全部可解释。" },
    en: { label: "I want to watch the market", why: "Open Signals and read today's score + reason + source, fully explainable." },
  },
  {
    id: "backtest",
    icon: "🧪",
    href: "/backtest",
    zh: { label: "我想回测我的想法", why: "用历史数据回放一个策略，看收益曲线与风险。" },
    en: { label: "I want to backtest an idea", why: "Replay a strategy on historical data — see the equity curve and risk." },
  },
  {
    id: "automate",
    icon: "🤖",
    href: "/copilot",
    // 诚实披露能力(防「任意设备都能本地跑」的误导)：诊断任意设备可用；本地 LLM 需 WebGPU，无则降级云端。
    // 与 /copilot 真实行为一致(见 lib/ai.js / lib/modelRecommend.js)；无虚构数字/评分。
    zh: { label: "我想用 AI 自动化交易", why: "本地 AI 副驾驶：诊断任意设备可用；本地 LLM 需 WebGPU(无则降级云端)。把你的规则变成可执行动作。" },
    en: { label: "I want to automate with AI", why: "A local AI copilot: diagnosis works on any device; the on-device LLM needs WebGPU (else cloud fallback). Turns your rules into actions." },
  },
  {
    id: "team",
    icon: "🏢",
    href: "/pricing",
    zh: { label: "我是团队 / 量化基金", why: "团队席位、角色权限与 API 配额，按规模选档。" },
    en: { label: "I'm a team / quant fund", why: "Team seats, role-based access, and API quota — pick a tier by scale." },
  },
];

// 取某语言的意图列表（纯函数、SSR 安全）。未知 lang → 回退中文。
export function getIntentTargets(lang = "zh") {
  const L = lang === "en" ? "en" : "zh";
  return ONBOARDING_INTENTS.map((it) => ({
    id: it.id,
    icon: it.icon,
    href: it.href,
    label: it[L].label,
    why: it[L].why,
  }));
}

// 纯函数：意图 id → { href, title, why, fallback }，title/why 按 lang 本地化（对齐 planMatch/toolRouter）。
// 未知意图 → 回退【价值优先默认】/signals（fastest time-to-value，非销售页），fallback=true；绝不抛错。
export function matchIntent(intentId, lang = "zh") {
  const L = lang === "en" ? "en" : "zh";
  const it = ONBOARDING_INTENTS.find((x) => x.id === intentId);
  if (!it) {
    // 回退到「价值优先」默认入口（/signals），而非销售页。
    return {
      href: "/signals",
      title: L === "en" ? "Today's signals" : "今日信号",
      why: L === "en" ? "Start with one signal card: score + reason + source." : "从一张信号卡开始：评分 + 理由 + 来源。",
      fallback: true,
    };
  }
  return {
    href: it.href,
    title: it[L].label,
    why: it[L].why,
    fallback: false,
  };
}

const moduleDefault = {
  ORIENTATION_STEPS,
  ORIENTATION_STORAGE_KEY,
  isOrientationSeen,
  markOrientationSeen,
  getOrientation,
  ONBOARDING_INTENTS,
  getIntentTargets,
  matchIntent,
};

export default moduleDefault;
