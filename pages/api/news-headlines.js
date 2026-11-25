// pages/api/news-headlines.js — 突发新闻标题取数 API（GET /api/news-headlines）
//
// 角色：让客户端「看到」突发新闻流（Feature D 闭环）——用户设告警 → 服务端 cron 命中推送 →
// 客户端在此面板看新闻流并高亮命中自己告警的标题。取数打 GDELT（免费、无 key、全球），故与
// /api/marketdata 同范式：edge runtime + toEdge + 按 IP 限流 + 短 TTL 缓存（防配额放大）。
//
// 设计：
//   - 405 非 GET；参数 timespan / query / limit（默认 1h / 20 / 上限 50）。
//   - 隐私：只回标题元数据（title/url/source/ts/severity），绝不含用户 PII / 订阅信息。
//   - 优雅降级：lib/newsFeed.fetchHeadlines 所有错误路径返回 { headlines:[], live:false }（不抛），
//     故本 API 恒 200；live=false 多为「无 fetch / 网络异常 / 源不可达」，前端据此显示「不可用」。
//   - 仅缓存 live=true 的结果（避免把「无 fetch」的空粘连成缓存）；60s TTL（新闻快变）。
export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
export default toEdge(handler);

import { fetchHeadlines } from "../../lib/newsFeed.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";

// 惰性限流器（per-isolate，按客户端 IP）：防 GDELT 配额/成本放大，默认 30/min。
let _limiter;
function getNewsHeadlinesLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.NEWS_HEADLINES_RATE_LIMIT_PER_MIN) || 30);
  return _limiter;
}

// 短 TTL 内存缓存（Node 随进程、edge 随 isolate 存活）；新闻快变，60s 足够。
const cache = new Map();
const HEADLINE_TTL = 60 * 1000;

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.t > hit.ttl) {
    cache.delete(key);
    return null;
  }
  return hit.v;
}
function cacheSet(key, v, ttl) {
  cache.set(key, { v, t: Date.now(), ttl });
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }

  // 限流（按客户端 IP）：防第三方配额放大
  const rl = getNewsHeadlinesLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // Web 标准 URL 解析 query（edge + node 双兼容；不依赖 req.query 是否被填充）
  const params = new URL(req.url, "http://localhost").searchParams;
  const timespan = params.get("timespan") || "1h";
  const query = params.get("query") || undefined;
  const limitRaw = Number(params.get("limit"));
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 50) : 20;

  const cacheKey = `news:${timespan}:${query || ""}:${limit}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.status(200).json(cached);

  const result = await fetchHeadlines({ timespan, query, limit });
  const payload = {
    ok: true,
    headlines: result.headlines || [],
    live: !!result.live,
    errors: Number(result.errors) || 0,
    timespan,
  };
  // 仅缓存「拿到真实响应」的结果（live=true）；live:false 不缓存，避免空粘连。
  if (payload.live) cacheSet(cacheKey, payload, HEADLINE_TTL);
  return res.status(200).json(payload);
}