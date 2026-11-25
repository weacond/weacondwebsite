// lib/newsFeedClient.js — 客户端 best-effort 拉突发新闻流（GET /api/news-headlines）
//
// 镜像 lib/newsAlertsClient.js / lib/alertsClient.js 范式：SSR / 无 window → no-op（空）；
// 网络失败 → 回退 localStorage 缓存（若有）；绝不抛。供 watchlist 的「突发新闻流」面板渲染；
// 命中用户告警的高亮在 UI 层用 lib/newsAlerts.selectFiredNewsAlerts（纯函数）。
// 隐私：只回标题元数据（title/url/source/ts），绝不含用户 PII / 订阅信息。
const CACHE_KEY = "weacond_news_headlines";
const CACHE_TTL = 60 * 1000; // 与服务端 60s TTL 对齐

function empty() {
  return { headlines: [], live: false, errors: 0, timespan: "1h" };
}

function cacheRead() {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || typeof o.t !== "number" || Date.now() - o.t > CACHE_TTL) return null;
    return o.v;
  } catch {
    return null;
  }
}

function cacheWrite(v) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ v, t: Date.now() }));
  } catch {
    /* ignore */
  }
}

/**
 * best-effort 拉取突发新闻流。
 * @param {object} [opts]
 * @param {string} [opts.timespan="1h"]  取数时间窗
 * @param {string} [opts.query]          GDELT 查询（可选；缺省取全局热点）
 * @param {number} [opts.limit=20]       上限（服务端封顶 50）
 * @returns {Promise<{headlines:Array, live:boolean, errors:number, timespan:string}>}
 */
export async function fetchNewsHeadlines(opts = {}) {
  if (typeof window === "undefined") return empty(); // SSR / 无浏览器
  const timespan = opts.timespan || "1h";
  const query = opts.query || undefined;
  const limit = opts.limit || 20;
  const q = query ? `&query=${encodeURIComponent(String(query))}` : "";
  const url = `/api/news-headlines?timespan=${encodeURIComponent(timespan)}&limit=${limit}${q}`;
  const cached = cacheRead();
  try {
    const res = await fetch(url);
    if (!res.ok) return cached || empty();
    const data = await res.json();
    const out = {
      headlines: Array.isArray(data.headlines) ? data.headlines : [],
      live: !!data.live,
      errors: Number(data.errors) || 0,
      timespan: data.timespan || timespan,
    };
    if (out.live) cacheWrite(out); // 仅缓存「拿到真实响应」的结果
    return out;
  } catch {
    return cached || empty(); // 网络失败 → 回退缓存（绝不抛）
  }
}

// 测试用：导出缓存读写（可注入 window/localStorage 单测其降级逻辑）。
export const __test = { cacheRead, cacheWrite, CACHE_KEY, CACHE_TTL };