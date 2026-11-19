// pages/api/web-vitals.js — 核心网页指标(CWV)上报端点（Edge，恒不 500，graceful 降级）
//
// 镜像 /api/nps.js 范式（toEdge + 405/429/422/202 + 限流 + logStructured + 可选 sink），
// 区别：CWV 上报【高频】（每页一次，且 sendBeacon 在卸载时发），故默认限流更高（120/min，
// 可配 WEB_VITALS_RATE_LIMIT_PER_MIN），挡突发但放正常观测流量。
// 守护顺序（network-free 优先）：
//   非 POST     → 405
//   超限流(IP)  → 429（带 Retry-After）
//   指标非法    → 422（invalid_metric / invalid_value——绝不回传请求内容）
//   合法        → 记录 + 可选转发 → 202（仅回 rating，不含 PII / 原始 UA 全文）
// 单一事实源：buildWebVitalsRecord（lib/webVitals.js）；限流 lib/rateLimit.js；错误信封 lib/errorEnvelope.js。
// 优雅降级：未配 WEB_VITALS_SINK_URL 时仅写 Cloudflare Logs（台账），仍 202。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
import { buildWebVitalsRecord } from "../../lib/webVitals.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { errorBody, logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。CWV 高频，默认 120/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.WEB_VITALS_RATE_LIMIT_PER_MIN) || 120);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：挡突发观测流量 / 对通道的 DoS
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const body = await readJsonBody(req);
  const built = buildWebVitalsRecord(body, { source: "api" });
  if (!built.ok) {
    // 422：metric/value 非法——不回传任何请求内容
    return res.status(422).json(errorBody(built.error));
  }

  const record = built.record;
  logStructured("web_vital", record);

  // 可选转发到 sink（时序库 / 分析平台）；失败不影响 202（诚实降级）
  let forwarded = false;
  const sink = process.env.WEB_VITALS_SINK_URL;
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
  // 202 Accepted：仅回 rating（供前端可选展示），不含 PII / 原始内容
  res.status(202).json({ ok: true, rating: record.rating, forwarded });
}