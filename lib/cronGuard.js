// lib/cronGuard.js — 内部触发端点的密钥守卫（单一事实源，供 cron/alerts.js 与 cron/alerts/health.js 共用）
//
// 背景：Cloudflare Cron Trigger（以及多数托管 cron）**不能给定时请求设自定义 header**，
// 只能把触发 URL 固定。若守卫只认 header（x-cron-secret / Bearer），CF cron 必 401、永不触发。
// 故本守卫同时认三类来源，任一匹配即放行：
//   1) header  x-cron-secret: <secret>          —— 外部 cron / cURL / HTTP 触发器（能设 header）
//   2) header  Authorization: Bearer <secret>   —— 同上，Bearer 形式
//   3) query   ?x-cron-secret=<secret>          —— Cloudflare Cron Trigger（不能设 header，只能把 token 放进调度 URL）
//   3') query  ?token=<secret>                  —— 同上，短别名
//
// 设计（镜像全局「未配置即 inert / 绝不抛」范式）：
//   - 未配 cronSecret（空）→ 放行（dev/灰度），由调用方自行 warn。
//   - 配了 cronSecret → 上述任一来源常量时间匹配 → 放行；否则拒绝（调用方返 401）。
//   - 隐私：仅比较、绝不回传 / 记录密钥值；非标准 URL / 无 query → 优雅忽略。
//   - 安全：比较用常量时间（timingSafeEqual），避免 === 短路带来的时序侧信道。
//
// 诚实标注：query 形式把 token 暴露在 URL（可能被 CDN/代理/Referer 日志记录）。
// 仅用于内部触发、无公网暴露面时可接受；高敏感场景请改用能设 header 的触发器。

// 常量时间字符串比较（避免 === 的短路时序侧信道；长度不同直接 false）。
export function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// 从 request 取出所有候选 token（header + query 三来源合一；req 可能是 Web Request 或有 .url 的 mock，也可能无 url）。
// 绝不抛；无 url / 非标准 URL → 仅返回 header 候选。
export function extractCronToken(req) {
  const out = [];
  const headers = (req && req.headers) || {};
  // header x-cron-secret：优先 Web Headers.get()，回退下标（测试 mock）
  const hx = headers.get && headers.get("x-cron-secret");
  if (typeof hx === "string" && hx) out.push(hx);
  const hx2 = headers["x-cron-secret"];
  if (typeof hx2 === "string" && hx2) out.push(hx2);
  // header Authorization: Bearer <secret>
  const auth = (headers.get && headers.get("authorization")) || headers["authorization"] || "";
  if (typeof auth === "string" && auth.startsWith("Bearer ")) out.push(auth.slice(7));
  // query ?x-cron-secret= / ?token=（Cloudflare Cron 唯一可行通道）
  try {
    const raw = req && req.url;
    if (typeof raw === "string" && raw) {
      const u = new URL(raw);
      const q1 = u.searchParams.get("x-cron-secret");
      const q2 = u.searchParams.get("token");
      if (typeof q1 === "string" && q1) out.push(q1);
      if (typeof q2 === "string" && q2) out.push(q2);
    }
  } catch (_e) {
    /* 非标准 URL → 忽略 query，仅保留 header 候选 */
  }
  return out;
}

// 守卫：未配 → 放行；配了 → 任一候选常量时间匹配 → 放行，否则拒绝。
export function passesCronGuard(req, cronSecret) {
  if (!cronSecret) return true; // 未配 secret → 放行（本地/灰度），调用方应自行 warn
  const candidates = extractCronToken(req);
  for (let i = 0; i < candidates.length; i++) {
    if (timingSafeEqual(candidates[i], cronSecret)) return true;
  }
  return false;
}

export default passesCronGuard;
