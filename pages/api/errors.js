export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
import { logStructured } from "../../lib/errorEnvelope.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// /api/errors — 客户端错误上报（轻量、零外部依赖）
// 由 ErrorBoundary 在捕获渲染异常时 fire-and-forget 调用。
// 存储：Cloudflare Logs（结构化、脱敏、带 correlationId，见 lib/errorEnvelope.js）。可选通过 env ERROR_SINK_URL 转发到外部监控。
// 设计目标：
//   1. 校验 + 按 IP 限流 + 字段截断，防滥用 / 日志膨胀。
//   2. 绝不下发或记录敏感信息（客户端只发 message/stack/url/ua，无 cookie/token）。
//   3. 外部转发失败不影响主流程（仍写本地日志）。

const MAX_MESSAGE = 1000;
const MAX_STACK = 4000;

// 惰性限流器：错误上报是 spam / 刷屏 / 日志膨胀重灾区，默认 50/min（可经 ERROR_RATE_LIMIT_PER_MIN 调整）。
// 统一用共享 lib/rateLimit.js（与 auth/checkout/nps 同一实现，单一事实源；其 getClientIp 本就「与 errors.js 一致」）。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.ERROR_RATE_LIMIT_PER_MIN) || 50);
  return _limiter;
}

function truncate(s, n) {
  if (typeof s !== "string") return "";
  return s.length > n ? s.slice(0, n) + "…(truncated)" : s;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 按 IP 限流（per-isolate，共享实现）：防客户端刷屏 / 滥用 / 日志膨胀
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // Edge runtime 不自动解析 req.body，必须手动 req.json()（与 ai.js 一致）
  let body;
  try {
    body = await req.json();
  } catch {
    return res.status(400).json({ error: "Invalid JSON body" });
  }

  // 校验：必须有一条字符串 message
  const message =
    body && typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return res.status(400).json({ error: "message is required" });
  }

  // 规范化 + 截断，构造日志负载
  const payload = {
    message: truncate(message, MAX_MESSAGE),
    stack: truncate(typeof body.stack === "string" ? body.stack : "", MAX_STACK),
    componentStack: truncate(
      typeof body.componentStack === "string" ? body.componentStack : "",
      MAX_STACK
    ),
    url: truncate(typeof body.url === "string" ? body.url : "", 2000),
    ua: truncate(typeof body.ua === "string" ? body.ua : "", 500),
    ts: new Date().toISOString(),
    ip: getClientIp(req),
  };

  // 主存储：Cloudflare Logs（结构化、脱敏、带 correlationId）
  logStructured("client_error", payload, { logger: console.error, prefix: "client-error" });

  // 可选外部转发（Sentry / Logfire 等），失败不影响主流程
  const sink = process.env.ERROR_SINK_URL;
  if (sink) {
    try {
      await fetch(sink, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch (e) {
      logStructured("client_error_sink_failed", { message: e.message }, {
        logger: console.error,
        prefix: "client-error",
      });
    }
  }

  // 204 No Content：客户端 fire-and-forget，不读响应体
  res.status(204).end();
}