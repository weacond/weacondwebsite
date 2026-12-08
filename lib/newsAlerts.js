// lib/newsAlerts.js — 突发新闻告警（breaking-news alerts）「触发条件 + 载荷」层
//
// 镜像 lib/alerts.js（价格告警触发条件）+ lib/alertDispatch.js（载荷/节流），但「触发」由
// 新闻标题命中（ticker 词边界 / 关键词子串 / 可选 severity）而非价格阈值。这是突发新闻
// Web Push 的「什么算触发」单一事实源：服务端 / Worker / 本地 cron 取标题后比对
// evaluateNewsAlert，命中即经 lib/pushSender 推送（分发主线复用 lib/alertDispatch）。
//
// 设计（项目招牌范式）：纯逻辑不依赖 React/DOM/网络，供 tests/newsAlerts.test.mjs 无网络单测；
// 优雅降级（非法输入 → null / 空数组，绝不抛）；隐私（载荷只含截断标题 / url / ticker / 关键词，
// 绝不含订阅明文或用户 PII）。
//
// 匹配规则（§0 锁定）：仅 ticker → ticker 命中；仅 keyword(s) → 任一 keyword 命中；
// 两者皆有 → ticker 命中 AND 任一 keyword 命中（精确、少误报）。severity 预留（默认不启用）。

const LANGS = ["zh", "en"];

// ticker 归一化：大写 + 仅保留 [A-Z0-9.-]（镜像 lib/alerts.js / pages/api/alerts.js）
function normalizeTicker(t) {
  return String(t || "").toUpperCase().replace(/[^A-Z0-9.\-]/g, "").trim();
}

// 关键词归一化：去空、去重（大小写不敏感）、保留原始大小写；字符串按 逗号 拆分（保留多词关键词）
function normalizeKeywords(kw) {
  let arr = [];
  if (Array.isArray(kw)) arr = kw;
  else if (typeof kw === "string") arr = kw.split(/[,，]/);
  const seen = new Set();
  const out = [];
  for (const k of arr) {
    const s = String(k || "").trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/**
 * 规范化一条突发新闻告警；非法（非对象 / ticker 与 keywords 皆空）→ null。
 * @param {object} a
 * @returns {{ id:string, ticker:(string|null), keywords:string[], severity?:number,
 *             active:boolean, createdAt:string }|null}
 */
export function normalizeNewsAlert(a) {
  if (!a || typeof a !== "object") return null;
  const ticker = normalizeTicker(a.ticker); // 可为 ""（仅关键词）
  const keywords = normalizeKeywords(a.keywords ?? a.keyword);
  if (!ticker && keywords.length === 0) return null; // 既无 ticker 又无关键词 → 非法
  const severityRaw = a.severity != null ? Number(a.severity) : undefined;
  const active = a.active === undefined ? true : a.active !== false; // 默认开启
  // 保留节流时间戳（lastFired / last_fired 两形态；供 lib/alertDispatch.shouldFireNow 读）——
  // 与价格告警一致：lastFired 是节流核心字段，规范化时不可丢。
  const lastFired = a.lastFired != null ? a.lastFired : a.last_fired != null ? a.last_fired : undefined;
  return {
    id: String(a.id || `news-${ticker || keywords.join("+")}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
    ticker: ticker || null,
    keywords,
    severity: Number.isFinite(severityRaw) ? severityRaw : undefined,
    active,
    createdAt: a.createdAt || new Date().toISOString(),
    lastFired,
  };
}

/** 由输入创建一条新闻告警（生成 id + createdAt）；非法 → null。 */
export function createNewsAlert(input) {
  return normalizeNewsAlert({ ...input, id: undefined, createdAt: undefined });
}

// 幂等签名：(ticker, 排序后关键词) 的去重键（供 upsert onConflict: user_id,signature，
// 使 "NVDA + [a,b]" 与 "NVDA + [b,a]" 视为同一条，避免重复告警）。
export function newsSignature(alert) {
  const a = normalizeNewsAlert(alert);
  const tk = a.ticker ? a.ticker : "";
  const kws = a.keywords ? a.keywords.slice().sort() : [];
  return tk + "|" + kws.join(",");
}

// ticker 词边界匹配：ticker 作为独立 token 出现在标题（防 "NVDA" 命中 "INVADA"）。
// lookaround 边界 = 非 [A-Za-z0-9] 或字符串边缘；大小写不敏感。
function tickerInTitle(ticker, title) {
  if (!ticker || !title) return false;
  const esc = String(ticker).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return new RegExp("(?<![A-Za-z0-9])" + esc + "(?![A-Za-z0-9])", "i").test(String(title));
  } catch (_e) {
    return false; // 极端正则异常 → 不命中（graceful）
  }
}

// 关键词匹配：任一关键词为标题子串（大小写不敏感）
function keywordMatches(keywords, title) {
  if (!Array.isArray(keywords) || keywords.length === 0 || !title) return false;
  const lower = String(title).toLowerCase();
  for (const k of keywords) {
    const lk = String(k || "").toLowerCase();
    if (lk && lower.includes(lk)) return true;
  }
  return false;
}

// severity 阈值门控：alert 无 severity → 恒满足；否则 headline.severity >= alert.severity
function severityPasses(alert, headline) {
  if (alert.severity == null || alert.severity === undefined) return true;
  const h = Number(headline && headline.severity);
  return Number.isFinite(h) ? h >= Number(alert.severity) : false;
}

// 按 §0 规则判定标题是否命中某条告警
function matchesTitle(alert, title) {
  const hasTicker = !!alert.ticker;
  const hasKw = Array.isArray(alert.keywords) && alert.keywords.length > 0;
  if (hasTicker && hasKw) return tickerInTitle(alert.ticker, title) && keywordMatches(alert.keywords, title);
  if (hasTicker) return tickerInTitle(alert.ticker, title);
  if (hasKw) return keywordMatches(alert.keywords, title);
  return false;
}

/**
 * 为一条触发的告警生成 Web Push 载荷（title / body / data）。
 * @param {object} alert  告警对象（含 ticker? / keywords[]）
 * @param {object} headline  { title, url?, source?, severity? }
 * @param {object} [meta]  { now?, lang? }
 * @returns {{ title:string, body:string, data:object }}
 */
export function buildNewsPushPayload(alert, headline, meta = {}) {
  const a = alert || {};
  const h = headline && typeof headline === "object" ? headline : {};
  const ticker = a.ticker ? String(a.ticker).toUpperCase() : "";
  const lang = LANGS.includes(meta.lang) ? meta.lang : "zh";
  // 隐私：body 仅截断标题（≤ 120 字）；data 只含 url / ticker / keyword，绝不含订阅 / PII
  const titleText = String(h.title || "").trim();
  const body = titleText.length > 120 ? titleText.slice(0, 117) + "…" : titleText;
  const keyword = Array.isArray(a.keywords) && a.keywords.length > 0 ? a.keywords[0] : null;
  const pushTitle =
    lang === "en"
      ? ticker
        ? `📰 Breaking: ${ticker}`
        : "📰 Breaking news"
      : ticker
        ? `📰 ${ticker} 突发新闻`
        : "📰 突发新闻";
  return {
    title: pushTitle,
    body,
    data: {
      type: "news_alert",
      ticker: ticker || null,
      keyword,
      headline: titleText || null,
      url: h.url != null ? String(h.url) : null,
      source: h.source != null ? String(h.source) : null,
      firedAt: meta.now || new Date().toISOString(),
    },
  };
}

/**
 * 单条告警是否被某条标题触发（仅 active 参与）；标题缺 title → false。
 * @param {object} alert
 * @param {object} headline
 * @param {object} [meta]
 * @returns {boolean}
 */
export function evaluateNewsAlert(alert, headline, _meta = {}) {
  const a = normalizeNewsAlert(alert);
  const h = headline && typeof headline === "object" ? headline : null;
  if (!a || a.active === false || !h) return false;
  const title = h.title != null ? String(h.title) : "";
  if (!title) return false;
  if (!matchesTitle(a, title)) return false;
  return severityPasses(a, h);
}

/**
 * 给定一批标题，返回其中触发的（alert × headline）对（空数组 = 无一触发）。
 * 同一 (alert.id, headline.id) 去重，只出现一次。
 * @param {object[]} newsAlerts
 * @param {object[]} headlines
 * @param {object} [meta]
 * @returns {{ alert:object, headline:object, payload:object }[]}
 */
export function selectFiredNewsAlerts(newsAlerts, headlines, meta = {}) {
  const arr = (Array.isArray(newsAlerts) ? newsAlerts : []).map(normalizeNewsAlert).filter(Boolean);
  const hs = Array.isArray(headlines) ? headlines : [];
  const fired = [];
  const seen = new Set();
  for (const a of arr) {
    for (const h of hs) {
      if (evaluateNewsAlert(a, h, meta)) {
        const hId = h && (h.id != null ? h.id : h.url != null ? h.url : h.title != null ? h.title : "");
        const key = String(a.id || "") + "::" + String(hId);
        if (seen.has(key)) continue;
        seen.add(key);
        fired.push({ alert: a, headline: h, payload: buildNewsPushPayload(a, h, meta) });
      }
    }
  }
  return fired;
}

// 测试用：导出内部匹配器（可单测 ticker 词边界 / keyword 子串 / severity / 归一化）
export const __test = { normalizeTicker, normalizeKeywords, tickerInTitle, keywordMatches, matchesTitle, severityPasses };