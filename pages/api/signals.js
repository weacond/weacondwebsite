// pages/api/signals.js — 对外信号 API（Edge 运行时，always 200，诚实 dataMode）
// 手册 §5 API 层 / Phase 4「信号 API」。返回按胜率排序的三引擎信号 + 置信区间 + 假设 + 免责。
//
// §0{hhhh} 真实行情接入：有 ALPHA_VANTAGE_API_KEY 且上游成功 → 技术面用真实 K 线重算
// （enrichWithLiveTechnicals，与 /signals 页面同款公式），dataMode 按实际结果标
// live / partial / estimated；上游失败/无 key → 演示分降级 + dataMode:estimated（绝不冒充）。
//
// 配额防护（AV 免费档 5 req/min、25 req/day——6 标的/请求，放大风险高于 /api/marketdata）：
//   - 按 IP 限流，默认 6/min（SIGNALS_RATE_LIMIT_PER_MIN 可调）：每请求最多打 6 次 AV，
//     6/min 已是最坏 36 次/min 的放大上限，再低会伤合法轮询。
//   - 内存缓存 15min，且【只缓存全 live 结果】：partial/estimated 不进缓存，下次立即重试
//     （镜像 §0{gggg} 失败不缓存契约；AV 恢复不被 TTL 固化）。
import { buildSignalApi, DEFAULT_UNIVERSE, enrichWithLiveTechnicals } from "../../lib/signalApi.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";

export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
// 测试钩子（镜像 marketdata.js 可测性先例）：清空模块级缓存，防跨用例串扰。
// 仅测试环境调用；生产无影响（cache 随 isolate 存活，钩子不改变行为）。
// 注意：挂在 toEdge 包装后的默认导出上（测试 import 的就是这个）。
const wrapped = toEdge(handler);
wrapped.__clearCache = () => cache.clear();
export default wrapped;

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。
let _limiter;
function getSignalsLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.SIGNALS_RATE_LIMIT_PER_MIN) || 6);
  return _limiter;
}

// 简单内存缓存（TTL）：随 isolate 存活。信号数据日频变化，15min 足够（与 /api/marketdata 同口径）。
const cache = new Map();
const SIGNALS_TTL = 15 * 60 * 1000;

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：防第三方 API 配额/成本放大（每请求最多 6 次 AV 调用）
  const rl = getSignalsLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const cached = cache.get("signals");
  if (cached && Date.now() - cached.t < cached.ttl) {
    return res.status(200).json(cached.v);
  }

  // 真实行情重算（诚实降级：无 key/上游失败 → 演示分 + estimated，绝不冒充 live）
  const { universe, liveCount, total } = await enrichWithLiveTechnicals(DEFAULT_UNIVERSE);
  const dataMode = liveCount === 0 ? "estimated" : liveCount === total ? "live" : "partial";

  const body = buildSignalApi(universe, undefined, {
    generatedAt: new Date().toISOString(),
    dataMode,
  });

  // 只缓存全 live 结果（§0{gggg} 契约）：partial/estimated 下次请求立即重试真实源
  if (dataMode === "live") {
    cache.set("signals", { v: body, t: Date.now(), ttl: SIGNALS_TTL });
  }

  res.setHeader("Cache-Control", "public, max-age=300");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.status(200).json(body);
}
