// pages/api/csp-report.js — CSP 违规报告收集端点（Edge，恒不 500，graceful 降级）
//
// §0{ffff}：CSP 转正路径第一步（DEV_HANDOVER §5/§9.3）——next.config.js 的
// Content-Security-Policy-Report-Only 现已带 `report-uri /api/csp-report`，
// 浏览器违规报告 POST 到这里 → 解析归一化（lib/cspReport.js）→ Cloudflare Logs
// （evt=csp_violation，经 logStructured 脱敏+截断）。观察期攒够数据后，运营方
// 再去掉 -Report-Only 翻强执行（届时按报告收紧 script/style 的 'unsafe-inline'）。
//
// 镜像 /api/errors.js + /api/web-vitals.js 范式：
//   toEdge + 非 POST→405 + 按 IP 限流→429 + 非法→422（不回显请求内容）+ 204 收尾。
// 与两者的差异：
//   - 响应恒 204 No Content（浏览器 fire-and-forget，不读响应体；errors.js 同款）。
//   - 限流默认 30/min（CSP_REPORT_RATE_LIMIT_PER_MIN 可调）：违规报告是低频观测流量，
//     比 CWV(120) 更严、比支付(10) 更宽——观察期防某页配错导致报告刷屏即可。
//   - 可选转发 CSP_REPORT_SINK_URL（外部分析/监控），失败不影响 204（诚实降级）。
// 隐私：只落白名单字段（document-uri/指令/策略文本），script-sample 与 referrer
//   在 lib/cspReport.js 已丢弃；logStructured 再脱敏高敏键 + 截断。
export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
import { parseCspReports } from "../../lib/cspReport.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { errorBody, logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。低频观测流量，默认 30/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.CSP_REPORT_RATE_LIMIT_PER_MIN) || 30);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate 诚实降级）：挡某页 CSP 配错导致的报告刷屏 / 对端点 DoS
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const body = await readJsonBody(req);
  const parsed = parseCspReports(body);
  if (!parsed.ok) {
    // 422：非法/空报告——不回传任何请求内容（镜像 web-vitals 的 422 契约）
    return res.status(422).json(errorBody(parsed.error));
  }

  // 主存储：Cloudflare Logs（结构化、脱敏、带 correlationId）
  for (const record of parsed.reports) {
    logStructured("csp_violation", record);
  }
  // 诚实上报被丢弃的条目（超限/单条非法）——不静默装没收到
  if (parsed.dropped > 0) {
    logStructured("csp_violation_dropped", { dropped: parsed.dropped });
  }

  // 可选转发到 sink（外部分析/监控）；失败不影响 204（诚实降级，镜像 errors.js）
  const sink = process.env.CSP_REPORT_SINK_URL;
  if (sink) {
    try {
      await fetch(sink, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ received: parsed.reports.length, dropped: parsed.dropped, reports: parsed.reports }),
      });
    } catch (e) {
      logStructured("csp_violation_sink_failed", { message: e && e.message ? e.message : String(e) }, {
        logger: console.error,
        prefix: "csp-report",
      });
    }
  }

  // 204 No Content：浏览器 fire-and-forget，不读响应体
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Robots", "noindex, nofollow");
  res.status(204).end();
}