// lib/newsDispatch.js — 突发新闻告警「评估 + 节流 + 分发」主线（纯逻辑 + 注入适配器）
//
// 角色：突发新闻告警的服务端主线（平行 lib/alertDispatch.js 的价格主线）。
//   给定 newsAlerts + headlines + 订阅 + 一个 send 适配器，算出哪些告警被哪些标题触发、
//   为命中者（payload 由 lib/newsAlerts.buildNewsPushPayload 生成）经注入的 send 分发，
//   返回可审计汇总。
//
// 设计（镜像项目招牌范式 + 平行价格主线）：
//  - 纯逻辑（runNewsEvaluation）不依赖网络/DOM/Supabase，供 tests/newsDispatch.test.mjs 无网络单测。
//  - 复用单一事实源：lib/newsAlerts.selectFiredNewsAlerts（触发判定 + 载荷）+ lib/alertDispatch.shouldFireNow
//    （节流，与价格告警同一套 last_fired 机制，零重复）。
//  - 优雅降级：无触发 / 无发送器 / 无订阅 / 全被节流 → 返回 preview 汇总，绝不抛、绝不 500。
//  - 隐私：汇总只含 ticker / keyword / 截断标题 / url / 计数，绝不含订阅明文或用户 PII。
//
// 说明：本文件为「平行主线」（不重构价格主线 runAlertEvaluation），保价格路径零回归；
// 若日后要做通用化，可把「fired → 节流 + 分发 + 410 清理」抽成共享 dispatchFired（需补价格回归测试）。

import { shouldFireNow } from "./alertDispatch.js"; // 节流单一事实源（与价格告警共用）
import { selectFiredNewsAlerts } from "./newsAlerts.js";

const LANGS = ["zh", "en"];

// 把一条触发对投影为汇总条目（隐私：仅 ticker / 首关键词 / 截断标题 / url，无 PII）
function projectNewsFired(f) {
  const alert = f.alert || {};
  const headline = f.headline || {};
  return {
    ticker: alert.ticker || null,
    keyword: Array.isArray(alert.keywords) && alert.keywords.length > 0 ? alert.keywords[0] : null,
    headline: headline.title ? String(headline.title).slice(0, 120) : null,
    url: headline.url != null ? String(headline.url) : null,
  };
}

/**
 * 编排：评估（标题命中）+ 节流 + 分发 + 死订阅清理。
 * @param {object} ctx
 * @param {object[]} [ctx.newsAlerts]   突发新闻告警
 * @param {object[]} [ctx.headlines]    近期标题 { id, title, url, source?, ts? }
 * @param {object[]} [ctx.subscriptions] Web Push 订阅
 * @param {(sub, payload, info)=>any} [ctx.send] 注入分发器；缺省则纯预览
 * @param {string} [ctx.lang] "zh" | "en"
 * @param {string} [ctx.now]  ISO 时间戳（测试可注入，确定性）
 * @param {number} [ctx.nowMs] 当前时刻 ms（节流用）
 * @param {number} [ctx.cooldownMs] 同一告警两次触发最小间隔 ms；<=0（默认）= 不节流
 * @returns {Promise<object>} 汇总 { evaluated, fired, throttled, subscribers, dispatched,
 *             expiredSubscriptions, preview, reason, alerts }
 */
export async function runNewsEvaluation(ctx = {}) {
  const newsAlerts = Array.isArray(ctx.newsAlerts) ? ctx.newsAlerts : [];
  const headlines = Array.isArray(ctx.headlines) ? ctx.headlines : [];
  const nowIso = ctx.now || new Date().toISOString();
  const parsedNow = Date.parse(nowIso);
  const nowMs = ctx.nowMs != null ? Number(ctx.nowMs) : Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const cooldownMs = Number(ctx.cooldownMs) > 0 ? Number(ctx.cooldownMs) : 0;
  const lang = LANGS.includes(ctx.lang) ? ctx.lang : "zh";

  // 触发判定 + 载荷（lib/newsAlerts 单一事实源）
  const fired = selectFiredNewsAlerts(newsAlerts, headlines, { now: nowIso, lang });
  const subscriptions = Array.isArray(ctx.subscriptions) ? ctx.subscriptions : [];
  const send = typeof ctx.send === "function" ? ctx.send : null;

  // 节流：cooldownMs>0 时，距上次触发 < cooldownMs 的告警本轮跳过（复用 shouldFireNow，与价格告警一致）
  let eligible = fired;
  let throttled = 0;
  if (cooldownMs > 0) {
    eligible = [];
    for (const f of fired) {
      if (shouldFireNow(f.alert, nowMs, cooldownMs)) eligible.push(f);
      else throttled += 1;
    }
  }

  const summary = {
    evaluated: newsAlerts.length,
    fired: fired.length,
    throttled,
    subscribers: subscriptions.length,
    dispatched: 0,
    expiredSubscriptions: [], // 410 Gone 死订阅（{id?,endpoint} 去重）
    preview: true,
    reason: null,
    alerts: eligible.map(projectNewsFired),
  };

  // 无任何触发 → 纯预览
  if (fired.length === 0) {
    summary.reason = "nothing_fired";
    return summary;
  }
  // 有触发但无分发器 → 预览
  if (!send) {
    summary.reason = "no_sender";
    return summary;
  }
  // 有触发、有分发器但无订阅 → 预览
  if (subscriptions.length === 0) {
    summary.reason = "no_subscribers";
    return summary;
  }
  // 有触发但全被节流 → 预览
  if (eligible.length === 0) {
    summary.reason = "throttled_all";
    return summary;
  }

  // 真实分发：每条「本轮应触发」× 每个订阅（广播式；单条失败不阻断其余）
  const expired = new Map(); // 去重键 → { id, endpoint }（隐私安全：绝不含订阅 keys 会话密钥）
  for (const f of eligible) {
    for (const sub of subscriptions) {
      let result;
      try {
        result = await send(sub, f.payload, { alert: f.alert, headline: f.headline, now: nowIso });
      } catch (_e) {
        /* 单条异常不阻断其余（graceful） */
        continue;
      }
      const delivered = result && typeof result === "object" ? result.ok === true : !!result;
      if (delivered) summary.dispatched += 1;
      // 410 Gone：厂商告知订阅过期/取消 → 收集去重，交 cron 删除
      if (result && typeof result === "object" && result.status === 410 && sub) {
        const id = sub.id != null ? sub.id : null;
        const endpoint = sub.endpoint != null ? sub.endpoint : null;
        if (id == null && endpoint == null) continue;
        const key = id != null ? "id:" + String(id) : "ep:" + String(endpoint);
        if (!expired.has(key)) expired.set(key, { id, endpoint });
      }
    }
  }
  summary.expiredSubscriptions = Array.from(expired.values());
  summary.preview = summary.dispatched === 0;
  return summary;
}

// 测试用：导出投影器（可单测隐私裁剪）
export const __test = { projectNewsFired };