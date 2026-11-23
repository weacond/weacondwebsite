// lib/alertDispatch.js — 价格告警「评估 + 推送分发」主线（纯逻辑 + 注入适配器）
//
// 背景（lib/alerts.js 是「触发条件层」，本文件是其缺的「服务端主线」）：
//   给定一批 alerts + 各 ticker 现价 + 订阅列表 + 一个 send(sub, payload, ctx) 适配器，
//   算出哪些告警触发、为命中者生成 Web Push 载荷、经注入的 send 分发，并返回可审计汇总。
//
// 设计（镜像项目招牌范式）：
//  - 纯逻辑（buildAlertPushPayload / selectFiredAlerts / runAlertEvaluation）不依赖网络/DOM/Supabase，
//    供 tests/alertDispatch.test.mjs 无网络单测（send 注入为假实现）。
//  - 复用 lib/alerts.js 的 evaluateAlert（单一事实源：「什么算触发」）。
//  - 优雅降级（镜像 /api/send-digest.js）：无分发器 / 无订阅 / 无触发 → 返回 preview 汇总，
//    绝不抛、绝不 500；真实分发只发生在有 send 且有订阅且有触发时。
//  - 隐私：载荷 / 汇总只含 ticker / 方向 / 阈值 / 现价 / 计数，绝不含订阅明文或用户 PII。
//
// 接线（后续薄入口，本文件不依赖）：
//   - alerts / subscriptions 由 Supabase 读取（lib/supabase.js service client，best-effort）；
//   - prices 由 lib/marketdata_real.js 取得；
//   - send 用 VAPID 私钥经 web-push（或 Workers 兼容实现）投递，未配则本入口退化为 preview。

import { evaluateAlert } from "./alerts.js";

const LANGS = ["zh", "en"];

/**
 * 为一条触发的告警生成 Web Push 载荷（title / body / data）。
 * @param {object} alert  告警对象（含 ticker / direction / price）
 * @param {number} price  触发现价
 * @param {object} [meta] { now?, lang? }
 * @returns {{ title:string, body:string, data:object }}
 */
export function buildAlertPushPayload(alert, price, meta = {}) {
  const a = alert || {};
  const ticker = String(a.ticker || "").toUpperCase();
  const dir = a.direction === "below" ? "below" : "above";
  const threshold = Number(a.price);
  const p = Number(price);
  const lang = LANGS.includes(meta.lang) ? meta.lang : "zh";
  const brokeWord = dir === "above" ? "above" : "below";
  const title =
    lang === "en"
      ? `🔔 ${ticker} ${brokeWord} ${threshold}`
      : `🔔 ${ticker} 触发${dir === "above" ? "突破" : "跌破"} ${threshold}`;
  const body =
    lang === "en"
      ? `Now ${p} (threshold ${threshold})`
      : `现价 ${p}（阈值 ${threshold}）`;
  return {
    title,
    body,
    data: {
      type: "price_alert",
      ticker,
      direction: dir,
      threshold,
      price: p,
      firedAt: meta.now || new Date().toISOString(),
    },
  };
}

/**
 * 在给定现价下，算出触发的告警（含载荷）。ticker 大小写不敏感；现价非有限数 / 缺价 → 跳过。
 * @param {object[]} alerts
 * @param {Record<string, number|string>} prices  { ticker: price }
 * @param {object} [meta] 透传给 buildAlertPushPayload
 * @returns {{ alert:object, price:number, payload:object }[]}
 */
export function selectFiredAlerts(alerts, prices, meta = {}) {
  const arr = Array.isArray(alerts) ? alerts : [];
  const P = prices && typeof prices === "object" ? prices : {};
  // 归一化为 { 大写 ticker: 数字 }，容忍键大小写不一致
  const norm = {};
  for (const k of Object.keys(P)) {
    const v = Number(P[k]);
    if (Number.isFinite(v)) norm[String(k).toUpperCase()] = v;
  }
  const fired = [];
  for (const a of arr) {
    const key = String((a && a.ticker) || "").toUpperCase();
    if (!key || !(key in norm)) continue;
    if (evaluateAlert(a, norm[key])) {
      fired.push({ alert: a, price: norm[key], payload: buildAlertPushPayload(a, norm[key], meta) });
    }
  }
  return fired;
}

/**
 * 读一条告警的「最近触发时刻」→ ms 时间戳或 null。
 * 容忍 snake（last_fired，Postgres 行）/ camel（lastFired，前端对象）/ 数字 ms / ISO 串。
 * @param {object} alert
 * @returns {number|null}
 */
export function lastFiredMs(alert) {
  if (!alert || typeof alert !== "object") return null;
  const raw = alert.lastFired != null ? alert.lastFired : alert.last_fired;
  if (raw == null) return null;
  const t = typeof raw === "number" ? raw : Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

/**
 * 是否在 nowMs 触发（节流判定）。
 * cooldownMs<=0 → 恒 true（不节流，默认行为）；否则「从未触发」或「距上次触发 >= cooldownMs」才 true。
 * @param {object} alert
 * @param {number} nowMs
 * @param {number} cooldownMs
 * @returns {boolean}
 */
export function shouldFireNow(alert, nowMs, cooldownMs) {
  if (!cooldownMs || cooldownMs <= 0) return true;
  const last = lastFiredMs(alert);
  if (last == null) return true;
  return nowMs - last >= cooldownMs;
}

/**
 * 编排：评估 + 节流 + 分发。
 * @param {object} ctx
 * @param {object[]} [ctx.alerts]
 * @param {Record<string, number>} [ctx.prices]
 * @param {object[]} [ctx.subscriptions] Web Push 订阅
 * @param {(sub, payload, info)=>any} [ctx.send] 注入分发器；缺省则纯预览
 * @param {string} [ctx.lang] "zh" | "en"
 * @param {string} [ctx.now] ISO 时间戳（测试可注入，确定性）
 * @param {number} [ctx.nowMs] 当前时刻 ms（节流用；缺省由 now 解析，解析失败退化为 Date.now）
 * @param {number} [ctx.cooldownMs] 同一条告警两次触发最小间隔 ms；<=0（默认）= 不节流，行为与既有完全一致
 * @returns {Promise<object>} 汇总 { evaluated, fired, throttled, subscribers, dispatched, expiredSubscriptions, preview, reason, alerts }
 */
export async function runAlertEvaluation(ctx = {}) {
  const alerts = Array.isArray(ctx.alerts) ? ctx.alerts : [];
  const nowIso = ctx.now || new Date().toISOString();
  const parsedNow = Date.parse(nowIso);
  const nowMs = ctx.nowMs != null ? Number(ctx.nowMs) : Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const cooldownMs = Number(ctx.cooldownMs) > 0 ? Number(ctx.cooldownMs) : 0;
  const fired = selectFiredAlerts(alerts, ctx.prices, { now: nowIso, lang: ctx.lang });
  const subscriptions = Array.isArray(ctx.subscriptions) ? ctx.subscriptions : [];
  const send = typeof ctx.send === "function" ? ctx.send : null;

  // 节流：cooldownMs>0 时，距上次触发 < cooldownMs 的告警本轮跳过（复用 schema last_fired，防轰炸）。
  // cooldownMs=0（默认）→ eligible=fired、throttled=0，行为与既有完全一致（零回归）。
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
    evaluated: alerts.length,
    fired: fired.length,
    throttled,
    subscribers: subscriptions.length,
    dispatched: 0,
    expiredSubscriptions: [], // 410 Gone 死订阅（{id?,endpoint} 去重）；供 cron 清理，避免每轮重试
    preview: true, // 默认「预览」（本运行未产生真实分发）
    reason: null,
    alerts: eligible.map((f) => ({
      ticker: f.alert.ticker,
      direction: f.alert.direction,
      threshold: f.alert.price,
      price: f.price,
    })),
  };

  // 无任何价格触发 → 纯预览
  if (fired.length === 0) {
    summary.reason = "nothing_fired";
    return summary;
  }
  // 有触发但无分发器 → 预览（镜像 send-digest「未配 provider → preview」）
  if (!send) {
    summary.reason = "no_sender";
    return summary;
  }
  // 有触发、有分发器但无订阅 → 预览
  if (subscriptions.length === 0) {
    summary.reason = "no_subscribers";
    return summary;
  }
  // 有触发但全被节流 → 预览（本轮无实际分发，reason 如实标注 throttled_all）
  if (eligible.length === 0) {
    summary.reason = "throttled_all";
    return summary;
  }

  // 真实分发：每条「本轮应触发」告警 × 每个订阅（当前广播式；单条失败不阻断其余）。
  // 结果感知：仅「成功投递」计入 dispatched；厂商回 410 Gone → 收进 expiredSubscriptions（去重）
  // 供 cron 清理死订阅（避免下轮反复重试同一过期端点）。
  const expired = new Map(); // 去重键 → { id, endpoint }（隐私安全：绝不含订阅 keys 会话密钥）
  for (const f of eligible) {
    for (const sub of subscriptions) {
      let result;
      try {
        result = await send(sub, f.payload, { alert: f.alert, price: f.price, now: nowIso });
      } catch (_e) {
        /* 单条异常不阻断其余（graceful，镜像 send-digest / 全局「绝不让异常中断批量」） */
        continue;
      }
      // 成功判定：对象结果看 ok===true；向后兼容旧适配器返回 truthy 非对象（如 1）→ 视为成功（零回归）。
      const delivered = result && typeof result === "object" ? result.ok === true : !!result;
      if (delivered) summary.dispatched += 1;
      // 410 Gone：厂商告知订阅已过期/被取消 → 收集去重（优先 id，回退 endpoint），交 cron 删除。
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
  // 全部失败 / 一条没成 → 仍视为「未真实送达」(preview=true)，但 fired 数如实保留
  summary.preview = summary.dispatched === 0;
  return summary;
}
