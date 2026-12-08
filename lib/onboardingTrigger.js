// lib/onboardingTrigger.js — 任务完成 → onboarding 序列日 + 邮件触发载荷（手册 §7 留存漏斗）
//
// 把「任务完成」映射到 lib/onboarding.js 的 7 日序列日，并组装 /api/send-digest 的载荷；
// 实际发送由调用方决定（端点配了 EMAIL_SEND_URL/TOKEN 才真发，否则返回预览，graceful 降级）。
// 纯函数、SSR 安全、可单测；不触网络、不存邮箱（to 由调用方填，端点校验）。
//
// 任务 → 日 映射（任务完成即「解锁」对应日；取已解锁的最高日为「下一个该发」）：
//   欢迎(Day0) 始终发；看完信号→Day1；学完→Day2；做过模拟盘→Day3。

export const TASK_TO_DAY = {
  seenSignals: 1, // Day1 · 让信号可解释
  seenTutorial: 2, // Day2 · 用历史验证
  trades: 3, // Day3 · 是真 edge 还是抛硬币（需 ≥1 笔模拟盘）
};
export const DEFAULT_DAY = 0; // Day0 · 欢迎
export const MAX_DAY = 6; // 与 onboarding.js 一致（Day0..6）

/**
 * 根据任务状态算「应发送的下一个 onboarding 日」（取已解锁的最高日，夹到 [0,6]）。
 * @param {{seenSignals?:boolean, seenTutorial?:boolean, trades?:number}} taskState
 * @returns {number} 0..6
 */
export function nextOnboardingDay(taskState = {}) {
  const t = taskState || {};
  let day = DEFAULT_DAY;
  if (t.seenSignals) day = Math.max(day, TASK_TO_DAY.seenSignals);
  if (t.seenTutorial) day = Math.max(day, TASK_TO_DAY.seenTutorial);
  if (Number(t.trades) > 0) day = Math.max(day, TASK_TO_DAY.trades);
  return Math.min(MAX_DAY, Math.max(0, day));
}

/**
 * 组装 /api/send-digest 的载荷（纯，不发网络；不含 to——由调用方填，端点校验邮箱）。
 * @param {object} taskState
 * @param {{name?:string, lang?:string}} opts
 */
export function buildOnboardingNotifyPayload(taskState = {}, opts = {}) {
  const day = nextOnboardingDay(taskState);
  const lang = opts.lang === "en" ? "en" : "zh";
  return {
    template: "onboarding",
    day,
    name: typeof opts.name === "string" ? opts.name.trim() : "",
    lang,
  };
}

/**
 * 客户端触发（fire-and-forget，SSR 安全，绝不抛错 / 不阻断 UX）。
 * 把载荷 POST 到 /api/send-digest；端点恒 200（未配 provider 时返回预览），故前端只「尽力发」。
 * @param {object} taskState
 * @param {{name?:string, lang?:string, endpoint?:string, fetchImpl?:Function}} opts
 */
export async function notifyOnboardingProgress(taskState = {}, opts = {}) {
  // 显式传入 fetchImpl（含 null）就用它（便于测试 / 注入）；未传才回落全局 fetch（浏览器 / SSR）。
  const fetchImpl = "fetchImpl" in opts ? opts.fetchImpl : typeof fetch === "function" ? fetch : null;
  if (!fetchImpl) return { sent: false, reason: "no_fetch" };
  const payload = buildOnboardingNotifyPayload(taskState, opts);
  // to 由调用方附加（纯 builder 不存邮箱）；非空才带上，端点会校验。
  if (typeof opts.to === "string" && opts.to.trim()) payload.to = opts.to.trim();
  try {
    const r = await fetchImpl(opts.endpoint || "/api/send-digest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { sent: Boolean(r && r.ok), day: payload.day, template: payload.template };
  } catch (_e) {
    return { sent: false, reason: "network", day: payload.day };
  }
}

const moduleDefault = {
  TASK_TO_DAY,
  DEFAULT_DAY,
  MAX_DAY,
  nextOnboardingDay,
  buildOnboardingNotifyPayload,
  notifyOnboardingProgress,
};

export default moduleDefault;
