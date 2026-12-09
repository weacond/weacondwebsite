// lib/emptyState.js — 空态文案单一事实源（纯函数、双语、可单测、SSR 安全）
//
// 把"无数据"从冷陈述（"暂无持仓"）变成温暖、可行动、带鼓励 + 单一 CTA 的引导。
// 这是"心理舒适"的核心杠杆之一：空屏 = 迷失/焦虑；一句温暖的话 + 一个明确的下一步 = 舒适。
//
// 心理学原则（baked in）：
//   · 降焦虑  —— 反复强调"虚拟资金/可退/免费够用"，把亏损/回撤重构为"学习"而非"失败"。
//     （合规：不承诺"无风险/零风险"——模拟盘的事实是"不碰真金白银"，照实说即可。）
//   · 降过载  —— 每态只给【一个】清晰下一步 + 【一个】CTA，绝不堆清单。
//   · 正向框架 —— "等你"/"随时可回来"/"不必一次看完"，去掉被推销/被评判的紧张感。
//   · 降摩擦  —— CTA 直指"从哪开始"的确切位置，而非让用户自己找。
//
// 契约：emptyState(kind, { lang }) → { icon, title, body, cta: {label,href} | null }
//   kind ∈ EMPTY_KINDS；未知 kind 回退 _default（绝不抛错）；
//   lang 仅 "en" 生效，其余一律 zh（与全站 useLanguage 一致）。

export const EMPTY_KINDS = [
  "positions", // 无持仓（模拟盘）
  "history", // 无已平仓记录
  "performance", // 无绩效
  "watchlist", // 无收藏
  "ebooks", // 无电子书
  "subscriptions", // 无订阅
  "signals", // 信号生成中 / 无信号
];

// 每个 kind：{ zh:{icon,title,body,cta}, en:{...} }。cta 为 null 表示该态无外链 CTA。
const COPY = {
  positions: {
    zh: {
      icon: "🌱",
      title: "还没开仓？这是你的虚拟资金练习场",
      body: "模拟账户不碰真金白银，亏也是经验。先在上方开一笔小仓，感受一次完整的进出场——比看十遍教程都管用。",
      cta: { label: "开第一笔模拟单", href: "/paper" },
    },
    en: {
      icon: "🌱",
      title: "No open position yet — your virtual-funds sandbox",
      body: "Paper trading never touches real money; even a loss is experience. Open one small position above to feel a full round-trip — worth more than ten tutorials.",
      cta: { label: "Open your first paper trade", href: "/paper" },
    },
  },
  history: {
    zh: {
      icon: "📈",
      title: "还没有已平仓记录",
      body: "先开一仓，在合适的价位平掉，这里会逐笔记录。每一笔都是一条学习曲线，不是一张成绩单。",
      cta: { label: "去开仓", href: "/paper" },
    },
    en: {
      icon: "📈",
      title: "No closed trades yet",
      body: "Open a position, close it at a sensible level, and each round-trip is logged here. Every trade is a learning curve, not a report card.",
      cta: { label: "Open a position", href: "/paper" },
    },
  },
  performance: {
    zh: {
      icon: "🪞",
      title: "绩效在你平掉第一笔后出现",
      body: "那是你纪律的镜子，不是成绩单。先平掉一笔，胜率、期望、最大回撤会在这里诚实呈现。",
      cta: { label: "查看完整绩效", href: "/performance" },
    },
    en: {
      icon: "🪞",
      title: "Performance appears after your first closed trade",
      body: "It's a mirror for your discipline, not a report card. Close one trade and win rate, expectancy and max drawdown show up here, honestly.",
      cta: { label: "See full performance", href: "/performance" },
    },
  },
  watchlist: {
    zh: {
      icon: "⭐",
      title: "还没有收藏的标的",
      body: "去信号页点 ☆，把感兴趣的加进来，随时回看。先关注 1–3 个就好——少即是多。",
      cta: { label: "去信号页添加", href: "/signals" },
    },
    en: {
      icon: "⭐",
      title: "Nothing saved yet",
      body: "Tap ☆ on the Signals page to add what you care about and revisit anytime. Start with just 1–3 — less is more.",
      cta: { label: "Add from Signals", href: "/signals" },
    },
  },
  ebooks: {
    zh: {
      icon: "📚",
      title: "图书馆还空着",
      body: "25 本双语投资读物在等你。从一本开始，不必一次看完——每天读一章就够了。",
      cta: { label: "浏览电子书", href: "/ebooks" },
    },
    en: {
      icon: "📚",
      title: "Your library is empty",
      body: "25 bilingual investing ebooks await. Start with one — no need to read them all; a chapter a day is plenty.",
      cta: { label: "Browse ebooks", href: "/ebooks" },
    },
  },
  subscriptions: {
    zh: {
      icon: "✨",
      title: "还没订阅？免费档已经够用",
      body: "免费功能足以入门；需要时再升级。7 天可退、随时可取消——没有任何压力。",
      cta: { label: "看看方案", href: "/pricing" },
    },
    en: {
      icon: "✨",
      title: "No plan yet? Free is enough to start",
      body: "The free tier gets you going; upgrade when you need to. 7-day refund, cancel anytime — zero pressure.",
      cta: { label: "See plans", href: "/pricing" },
    },
  },
  signals: {
    zh: {
      icon: "⏳",
      title: "信号生成中…",
      body: "稍等片刻。想先理解背后的思路？3 分钟教学比干等更值。",
      cta: { label: "看 3 分钟教学", href: "/learning" },
    },
    en: {
      icon: "⏳",
      title: "Generating signals…",
      body: "Just a moment. Want to understand the idea behind them first? A 3-minute tutorial beats waiting.",
      cta: { label: "Watch the 3-min tutorial", href: "/learning" },
    },
  },
  // 兜底：未知 kind 不抛错，给一句温暖、不施加压力的通用引导。
  _default: {
    zh: { icon: "🌤", title: "这里暂时空着", body: "别担心——从上面的下一步开始就行，你随时可以回来。", cta: null },
    en: { icon: "🌤", title: "It's empty for now", body: "No worries — just start with the next step above, and you can come back anytime.", cta: null },
  },
};

// 未知 kind → _default（绝不抛错、绝不返回 undefined）。
function resolveKind(kind) {
  return kind && COPY[kind] ? kind : "_default";
}

// 取某 kind 某语言的文案；lang 仅 "en" 生效，其余一律 zh。
function pick(kind, lang) {
  const entry = COPY[resolveKind(kind)];
  return lang === "en" ? entry.en : entry.zh;
}

// 主契约：emptyState(kind, { lang }) → { icon, title, body, cta }
// 返回新对象（深拷贝 cta），调用方可安全改而不污染单一事实源。
export function emptyState(kind, opts = {}) {
  const lang = opts.lang === "en" ? "en" : "zh";
  const src = pick(kind, lang);
  const cta = src.cta ? { label: src.cta.label, href: src.cta.href } : null;
  return { icon: src.icon, title: src.title, body: src.body, cta };
}

// 该 kind 是否提供 CTA（未知 kind 视为有兜底文案但无 CTA）。
export function hasCta(kind) {
  const entry = COPY[resolveKind(kind)];
  return !!(entry.zh.cta || entry.en.cta);
}

export default emptyState;
