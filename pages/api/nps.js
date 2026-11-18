// pages/api/nps.js — NPS 反馈端点（Edge，恒不 500，graceful 降级）
//
// 手册 §7 留存 / §10 KPI：NPS 0–10 打分入口（留存邮件 CTA 的落点 /nps 页调它）。
// 流程（守护顺序，network-free 优先）：
//   非 POST     → 405
//   超限流(IP)  → 429（默认 10/min，允许用户重试但挡刷分）
//   score 非法   → 422（invalid_score）——绝不回传请求内容
//   合法         → 记录 + 可选转发 → 202（响应仅回 classification，不含 PII / 原始内容）
//
// 单一事实源：buildNpsRecord（lib/loyalty.js）；限流 lib/rateLimit.js；错误信封 lib/errorEnvelope.js。
// 优雅降级：未配 NPS_SINK_URL 时仅写 Cloudflare Logs（台账），仍 202。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
import { buildNpsRecord } from "../../lib/loyalty.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { errorBody, logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。NPS 低频，默认 10/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.NPS_RATE_LIMIT_PER_MIN) || 10);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：挡刷分 / 对反馈通道的 DoS
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const body = await readJsonBody(req);
  const built = buildNpsRecord(body, { source: "api" });
  if (!built.ok) {
    // 422：score 非 0–10 整数——不回传任何请求内容
    return res.status(422).json(errorBody(built.error));
  }

  const record = built.record;
  logStructured("nps_response", record);

  // 可选转发到 sink（队列 / DB / 邮件回访）；失败不影响 202（诚实降级）
  let forwarded = false;
  const sink = process.env.NPS_SINK_URL;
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
  // 202 Accepted：仅回 classification（供前端展示感谢语），不含 PII / 原始内容
  res.status(202).json({ ok: true, classification: record.classification, forwarded });
}
