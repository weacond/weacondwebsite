export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 回测 API — POST /api/backtest
// Body: { strategy, params, config, preset }
// 使用 lib/backtest.js + lib/marketdata.js 运行回测

import { runFullBacktest } from "../../lib/marketdata.js";
import { STRATEGY_REGISTRY } from "../../lib/backtest.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";

// 惰性限流器：回测是 CPU 重操作，默认 30/min（合法用户调参多次仍够，远低于可被恶意打爆的量），
// 可经 BACKTEST_RATE_LIMIT_PER_MIN 调整。模式与 /api/checkout 一致。
let _limiter;
function getBacktestLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.BACKTEST_RATE_LIMIT_PER_MIN) || 30);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：防 CPU DoS（回测重计算）
  const rl = getBacktestLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  try {
    const { strategy, params, config, preset } = await readJsonBody(req);
    if (!strategy) {
      return res.status(400).json({ error: "strategy is required" });
    }
    // 客户端错误(未知策略)可回具体文案引导用户；此检查让内部异常不再误回 400 并泄 err.message。
    // 文案与 runFullBacktest 内部抛错保持一致(大写)，客户端体验不变。
    if (!STRATEGY_REGISTRY[strategy]) {
      return res.status(400).json({ error: `Unknown strategy: ${strategy}` });
    }
    const result = runFullBacktest({
      strategy,
      params: params || {},
      config: config || {},
      preset: preset || "SPY_2023",
    });
    // result.fingerprint：完整性 SHA-256（防"展示 A、卖 B"），前端/审计器可重算校验，无需信任传输的指标。
    res.status(200).json(result);
  } catch (err) {
    console.error("Backtest error:", err);
    // 内部异常一律回通用文案(§0s 安全加固)：绝不把 err.message(可能含内部异常细节)透给客户端。
    res.status(500).json({ error: "Backtest failed" });
  }
}
