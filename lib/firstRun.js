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
    zh: { title: "零风险试一次", body: "在模拟盘用 100% 虚拟资金试一笔——不碰真金白银、可撤销、随时退。" },
    en: { title: "Try it risk-free", body: "Paper-trade once with 100% virtual funds — no real money, reversible, cancel anytime." },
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

export default { ORIENTATION_STEPS, ORIENTATION_STORAGE_KEY, isOrientationSeen, markOrientationSeen, getOrientation };
