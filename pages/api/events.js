// pages/api/events.js — 漏斗事件上报端点(Edge,恒不 500,graceful 降级,§0u)
//
// 镜像 /api/web-vitals.js 范式(toEdge + 405/429/422/202 + 限流 + logStructured + 可选 sink),
// 区别:收 §0t 的漏斗事件(plan_matched / onboarding_intent / tool_open / …),默认限流 60/min
//(漏斗事件低频,可配 ANALYTICS_RATE_LIMIT_PER_MIN)。
// 守护顺序(network-free 优先):
//   非 POST   → 405
//   超限流(IP)→ 429(带 Retry-After)
//   事件非法/PII → 422(invalid_* / contains_pii——绝不回传请求内容)
//   合法      → logStructured("analytics_event") + 可选转发 sink → 202(仅回 { ok, forwarded })
// 单一事实源:buildAnalyticsEvent(lib/analyticsEvent.js);限流 lib/rateLimit.js;错误信封 lib/errorEnvelope.js。
// 优雅降级:未配 ANALYTICS_SINK_URL 时仅写 Cloudflare Logs(台账),仍 202(无需凭据即可落地)。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
import { buildAnalyticsEvent } from "../../lib/analyticsEvent.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { errorBody, logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500:包一层 toEdge,业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器:首次请求读 env,避免 Edge 冷启动期顶层 env 缺失。漏斗低频,默认 60/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.ANALYTICS_RATE_LIMIT_PER_MIN) || 60);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流(按客户端 IP,per-isolate):挡突发/对通道的 DoS
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const body = await readJsonBody(req);
  const built = buildAnalyticsEvent(body, { source: "api" });
  if (!built.ok) {
    // 422:事件非法/含 PII——不回传任何请求内容
    return res.status(422).json(errorBody(built.error));
  }

  const record = built.record;
  logStructured("analytics_event", record);

  // 可选转发到 sink(分析平台/时序库);失败不影响 202(诚实降级)
  let forwarded = false;
  const sink = process.env.ANALYTICS_SINK_URL;
  if (sink) {
    try {
      const r = await fetch(sink, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(record),
      });
      forwarded = r.ok;
    } catch (_e) {
      forwarded = false;
    }
  }

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Robots", "noindex, nofollow");
  // 202 Accepted:仅回 { ok, forwarded },不含 PII / 原始请求内容
  res.status(202).json({ ok: true, forwarded });
}