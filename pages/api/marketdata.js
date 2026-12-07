// 行情数据 API — GET /api/marketdata
// 查询参数: ?symbol=SPY&source=alphaVantage&apiKey=xxx
// 返回: { candles: [...], fundamentals: {...} }
//
// 注意：next-on-pages 要求所有非静态路由声明 edge runtime，否则构建拒绝出包。
// 原注释称 edge 下 res.status().json() 不支持——但项目内 subscription-status.js 等
// 已转 edge 的路由同样用 res.status().json() 且构建/运行正常，故该顾虑已过时；
// 缓存 Map 在 edge 下随 isolate 存活（日线 15min / FRED 1h 足够），Node 18+/edge 原生 fetch 够用。
export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

import { fetchRealCandlesStrict, generateMockCandlesFallback, fetchFundamentals, fetchFredSeries } from "../../lib/marketdata_real.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";

// 惰性限流器：行情打第三方（Alpha Vantage / FRED）有配额成本，默认 30/min（已带内存缓存，
// 合法用户取数极少，远低于可被恶意放大配额/成本的量），可经 MARKETDATA_RATE_LIMIT_PER_MIN 调整。
let _limiter;
function getMarketdataLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.MARKETDATA_RATE_LIMIT_PER_MIN) || 30);
  return _limiter;
}

// 简单内存缓存（TTL）：减少 Alpha Vantage / FRED 配额消耗。
// Node runtime 下随进程存活；edge 下随 isolate 存活。日线数据 15 分钟足够，FRED 日频 1 小时足够。
const cache = new Map();
const CANDLE_TTL = 15 * 60 * 1000; // 15 分钟
const FRED_TTL = 60 * 60 * 1000;   // 1 小时

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.t > hit.ttl) { cache.delete(key); return null; }
  return hit.v;
}
function cacheSet(key, v, ttl) {
  cache.set(key, { v, t: Date.now(), ttl });
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：防第三方 API 成本/配额放大
  const rl = getMarketdataLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // 用 Web 标准 URL 解析 query（edge + node 双兼容；不依赖 req.query 是否被填充）。
  const params = new URL(req.url, "http://localhost").searchParams;
  const symbol = params.get("symbol") || "SPY";
  const source = params.get("source") || "alphaVantage";
  const includeFundamentals = params.get("includeFundamentals") || "false";
  // 安全：优先用服务端 env 密钥；绝不信任 URL 里的 apiKey（会进日志 / Referer 造成泄漏）。
  // 仅当未配置 env（本地开发调试）时才允许 query 透传。
  const apiKey = process.env.ALPHA_VANTAGE_API_KEY || params.get("apiKey");

  // FRED 宏观系列（利率/通胀/就业/信用利差）：?fred=DFF,UNRATE,CPIAUCSL,BAMLC0A0CM
  const fredParam = params.get("fred");
  if (fredParam) {
    const ids = fredParam.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
    const fredKey = `fred:${[...ids].sort().join(",")}`;
    const cached = cacheGet(fredKey);
    if (cached) return res.status(200).json(cached);
    try {
      const fredKey2 = process.env.FREDSERIESKEY || apiKey;
      const series = await fetchFredSeries(ids, fredKey2);
      const payload = {
        type: "fred",
        // 诚实 live（§0{gggg}）：按实际返回的 series 内容判定（fetchFredSeries 静默跳过失败项）。
        // 有 key 但全部取数失败 → series 为空 → live:false（此前仅按 key 存在判定，
        // 会让上游失败时的空结果标成 live:true，/macro 的 FRED 徽章被误导）。
        // series 字典本身即逐项真相：消费方按 id 取值，缺失即无数据。
        live: Object.keys(series).length > 0,
        series,
      };
      // 只缓存非空结果：空/全失败不进缓存，下次请求立即重试（恢复不被 1h TTL 卡住）
      if (payload.live) cacheSet(fredKey, payload, FRED_TTL);
      res.status(200).json(payload);
    } catch (err) {
      // 500 路径一律回通用文案：绝不把上游 fetch 细节（HTTP 401 / 凭证相关 / 内部异常）透给
      // 客户端；真实错误仅落服务端日志。防信息泄漏（§0s 安全加固）。
      console.error("FRED error:", err);
      res.status(500).json({ error: "Market data unavailable" });
    }
    return;
  }

  // 日线取数 + 诚实 live 标注（§0{gggg}）：
  //   - 有 key 且上游成功 → 真实 K 线，live:true；【只缓存真实数据】（15min，防打满配额）
  //   - 无 key / 上游失败（限流信封 / HTTP 错 / 空或非法序列）→ 演示 K 线，live:false，【不缓存】
  //     （下次请求立即重试真实源，失败不被 TTL 固化）
  // 此前 live 仅按「key 是否存在」判定，而 fetchRealCandles 失败时静默回退 mock——
  // AV 宕机/限流时 mock 数据会被标成 live:true，误导 /backtest REAL 徽章、/paper 盯市、
  // cron 告警取价（.env.example 早已承诺「缺则 live=false」，此改动兑现该承诺并扩展到上游失败场景）。
  const candleKey = `candles:${symbol}:${source}`;
  let candles = null;
  let live = false;
  const candleCache = cacheGet(candleKey); // 缓存只含真实数据 → 命中即 live
  if (candleCache) {
    candles = candleCache;
    live = true;
  } else if (apiKey || source !== "alphaVantage") {
    // 严格取数：失败抛错（不静默 mock）→ 落入下方诚实降级分支
    try {
      candles = await fetchRealCandlesStrict({ symbol, source, apiKey });
      cacheSet(candleKey, candles, CANDLE_TTL);
      live = true;
    } catch {
      candles = null; // 上游失败/限流/非法序列 → 诚实降级
    }
  }
  if (!candles) {
    // 诚实降级：演示 K 线（随机游走，不触网、不缓存），live:false
    candles = generateMockCandlesFallback(symbol);
  }

  try {
    const result = {
      symbol,
      source,
      live,
      candles: candles.map((c) => ({
        date: c.date,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      })),
      count: candles.length,
      startDate: candles[0]?.date,
      endDate: candles[candles.length - 1]?.date,
    };

    if (includeFundamentals === "true") {
      result.fundamentals = await fetchFundamentals(symbol, apiKey);
    }

    res.status(200).json(result);
  } catch (err) {
    console.error("Market data error:", err);
    // 与上方 FRED 路径一致(§0s 安全加固)：500 一律回通用文案，绝不把上游 err.message
    // (可能含 HTTP 401 / 凭证 / 内部异常细节)透给客户端；真实错误仅落服务端日志。
    res.status(500).json({ error: "Market data unavailable" });
  }
}
