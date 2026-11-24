// lib/newsFeed.js — 突发新闻标题取数适配器（注入 fetch，纯编排，可无网络单测）
//
// 镜像 lib/priceResolver.js 范式：把「标题源」解析为「标准化 headline 数组」；fetch 可注入
// （测试用假实现，零网络），生产默认走 globalThis.fetch 打 GDELT。这是突发新闻告警主线的
// 「取数层」：cron 调本函数取近期标题，再喂给 lib/newsAlerts.selectFiredNewsAlerts。
//
// 设计（项目招牌范式）：
//  - 优雅降级（无 fetch / 网络抛 / 非 2xx / 坏 JSON / 空 → { headlines:[], live:false }，绝不抛）；
//    live=true 仅当拿到真实响应（源可达，与「是否有数据」解耦）。
//  - 时间窗（sinceMs）+ 上限（limit）；按 url/id 去重，保持稳定顺序。
//  - 源可插拔：默认 GDELT GDELTDOC（免费、无 key、全球）；NewsAPI 等留作扩展（source 入参预留）。
//  - 隐私：只回标题 / url / 来源域名 / 时间戳，绝不含用户 PII 或订阅信息。

// GDELT GDELTDOC（免费、无 key、全球）默认；NewsAPI 等可扩展。
const GDELT_DOC = "https://api.gdeltproject.org/api/v2/doc/doc";

// 解析时间戳：ISO 串 → Date.parse；GDELT 紧凑格式 YYYYMMDDTHHMMSSZ → 手动解析；失败 → undefined
function parseTs(v) {
  if (v == null) return undefined;
  const s = String(v);
  const t = Date.parse(s);
  if (Number.isFinite(t)) return t;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/.exec(s);
  if (m) {
    const u = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (Number.isFinite(u)) return u;
  }
  return undefined;
}

// 把任意源的原始文章归一化为 { id, title, url, source, ts, severity? }；空标题 → null
function normalizeHeadline(art, i) {
  if (!art || typeof art !== "object") return null;
  const title = String(art.title || art.headline || "").trim();
  if (!title) return null;
  const url = String(art.url || art.link || "");
  const ts = parseTs(art.seendate ?? art.publishedAt ?? art.time_iso ?? (art.time != null ? art.time * 1000 : undefined));
  return {
    id: url || `${title}-${i}`,
    title,
    url: url || null,
    source: art.domain || art.source || null,
    ts,
    severity: art.severity != null && Number.isFinite(Number(art.severity)) ? Number(art.severity) : undefined,
  };
}

/**
 * 取一批近期突发新闻标题。
 * @param {object} [opts]
 * @param {"gdeltdoc"|"newsapi"} [opts.source="gdeltdoc"]
 * @param {number} [opts.sinceMs]   仅取 ts >= sinceMs 的标题（缺省不过滤）
 * @param {number} [opts.limit=50]   上限
 * @param {string} [opts.timespan="1h"] GDELT timespan
 * @param {string} [opts.query]      GDELT 查询（缺省取全局热点）
 * @param {Function} [opts.fetch]    注入 fetch（缺省 globalThis.fetch）
 * @returns {Promise<{ headlines:Array, live:boolean, errors:number }>}
 */
export async function fetchHeadlines(opts = {}) {
  const fetchFn =
    typeof opts.fetch === "function"
      ? opts.fetch
      : typeof globalThis.fetch === "function"
        ? globalThis.fetch
        : null;
  const limit = Number(opts.limit) > 0 ? Number(opts.limit) : 50;
  const sinceMs = opts.sinceMs != null ? Number(opts.sinceMs) : undefined;
  const source = opts.source === "newsapi" ? "newsapi" : "gdeltdoc";

  // 无 fetch → 空（graceful，绝不抛）
  if (!fetchFn) return { headlines: [], live: false, errors: 0 };

  // 构造请求 URL（NewsAPI 需 key，未配 → inert 空；Phase 1 默认 GDELT）
  let url;
  try {
    if (source === "newsapi") {
      if (!opts.apiKey) return { headlines: [], live: false, errors: 0 }; // 无 key → inert
      url = `https://newsapi.org/v2/top-headlines?country=us&pageSize=${limit}&apiKey=${encodeURIComponent(String(opts.apiKey))}`;
    } else {
      const q = opts.query ? `&query=${encodeURIComponent(String(opts.query))}` : "";
      url = `${GDELT_DOC}?mode=artlist&format=json&maxrecords=${limit}&timespan=${encodeURIComponent(String(opts.timespan || "1h"))}${q}`;
    }
  } catch (_e) {
    return { headlines: [], live: false, errors: 1 };
  }

  // 网络 / 超时 → 空（graceful）
  let res;
  try {
    res = await fetchFn(url, { headers: { accept: "application/json" } });
  } catch (_e) {
    return { headlines: [], live: false, errors: 1 };
  }
  // 非 2xx / 非 Response → 空（容忍仅实现 .json 的极简 fetch 注入：仅当显式 ok===false 才判失败）
  if (!res || res.ok === false) return { headlines: [], live: false, errors: 1 };

  // 坏 JSON → 空（graceful）
  let raw;
  try {
    raw = await res.json();
  } catch (_e) {
    return { headlines: [], live: false, errors: 1 };
  }

  // GDELT / NewsAPI 均为 { articles:[...] }；容忍数组直传
  const arts = Array.isArray(raw) ? raw : Array.isArray(raw && raw.articles) ? raw.articles : [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < arts.length; i++) {
    const h = normalizeHeadline(arts[i], i);
    if (!h) continue; // 空标题 / 非对象
    if (seen.has(h.id)) continue; // 按 id/url 去重
    seen.add(h.id);
    if (sinceMs != null && h.ts != null && h.ts < sinceMs) continue; // 时间窗
    out.push(h);
    if (out.length >= limit) break; // 上限
  }
  // live=true：拿到真实响应（源可达），与「是否有数据」解耦（空 articles 仍 live=true）
  return { headlines: out, live: true, errors: 0 };
}

// 测试用：导出归一化器 + 端点（可单测时间戳解析 / 紧凑格式 / 降级）
export const __test = { normalizeHeadline, parseTs, GDELT_DOC };