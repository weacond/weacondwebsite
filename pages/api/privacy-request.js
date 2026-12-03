// pages/api/privacy-request.js — 数据主体请求（DSR）端点（Edge，恒不 500，graceful 降级）
//
// GDPR/CCPA：用户提交 访问/更正/删除/导出/撤回同意 请求。
// 流程（守护顺序，network-free 优先）：
//   非 POST        → 405
//   超限流(IP)     → 429（默认 5/min，防 DSR 滥用 / 对数据保护官的 DoS）
//   输入非法        → 422（invalid_type / invalid_email）——绝不回传任何内容
//   合法            → 记录 + 可选转发 → 202 Accepted（客户端只拿 id，绝不回传 PII）
//
// 注：readJsonBody 会吞掉非法 JSON 并返回 {}（与 /api/send-digest 一致），故空体 / 坏体
//     统一归一为 422 invalid_type（无独立 400 分支，避免死代码）。
//
// 单一事实源：校验/归一化复用 lib/privacyRequest.js；限流复用 lib/rateLimit.js。
// 优雅降级：未配 PRIVACY_REQUEST_SINK_URL 时仅写 Cloudflare Logs（台账），仍 202。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
import { buildPrivacyRequest } from "../../lib/privacyRequest.js";
import { getSupabaseServiceClient } from "../../lib/supabase.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { errorBody, logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。DSR 低频，默认 5/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.DSR_RATE_LIMIT_PER_MIN) || 5);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：防 DSR 滥用 / 对数据保护官的 DoS
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const body = await readJsonBody(req);
  const record = buildPrivacyRequest(body, { source: "api" });
  if (!record.ok) {
    // 422：输入非法（type 不在枚举 / email 格式错 / 空体）——不回传任何请求内容
    return res.status(422).json(errorBody(record.error));
  }

  // 记录到 Cloudflare Logs（DSR 台账；含请求者 email，为履行所必需，非泄漏）。
  // 用结构化日志：带 correlationId + 脱敏高敏键（保留 email）。
  logStructured("privacy_request", record);

  // 可选转发到 sink（队列 / 邮件 / DB）；失败不影响 202（诚实降级）
  let forwarded = false;
  const sink = process.env.PRIVACY_REQUEST_SINK_URL;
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

  // 可选落库到 dsr_requests（service_role；§隐私 DSR 台账，供 /admin/privacy 处理）。
  // 失败不影响 202（诚实降级）；未配 service_role key 时跳过（dev 模式，仅走 Cloudflare Logs 台账）。
  let persisted = false;
  const sb = getSupabaseServiceClient();
  if (sb) {
    try {
      const { error } = await sb.from("dsr_requests").insert({
        type: record.type,
        email: record.email,
        message: record.message,
        source: record.source,
        status: "open",
      });
      persisted = !error;
    } catch (_e) {
      persisted = false;
    }
  }

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Robots", "noindex, nofollow");
  // 202 Accepted：已接收、异步处理；响应体不含任何 PII（仅 id + type + forwarded + persisted）
  res.status(202).json({ ok: true, id: record.id, type: record.type, forwarded, persisted });
}
