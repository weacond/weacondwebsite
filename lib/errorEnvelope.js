// lib/errorEnvelope.js — 统一错误信封 + PII-free 结构化日志（纯核心，可单测）。
//
// 背景：各 API 路由的错误 / 日志格式不一（有的 {error,detail}、有的 {error}、有的 console.error）。
// 本模块提供【单一事实源】供新路由采用、现有路由逐步迁移：
//   - errorBody(code, detail?, meta?)：一致的错误响应体 { ok:false, error, detail?, ...meta }。
//   - sanitizeLog(ctx)：深拷贝 + 脱敏高敏键，让日志不泄 PII（但保留 email 等合法域数据）。
//   - logStructured(event, ctx, { logger })：构造带 correlationId + ts 的结构化记录并输出。
// 设计：零依赖、纯函数、可注入 logger / 随机 / 时钟（对齐 cookieConsent / analytics 的可测哲学）。
// 注：mcp.js 用自有 fail() 信封（JSON-RPC 域），本模块刻意不覆盖它，避免两种语义混淆。

// 稳定机器码：供 { error: code } 使用，前端可据此分支，而非匹配易变的人类文案。
export const ERR = {
  INVALID_JSON: "invalid_json",
  INVALID_INPUT: "invalid_input",
  UNAUTHORIZED: "unauthorized",
  NOT_FOUND: "not_found",
  RATE_LIMITED: "rate_limited",
  SERVICE_UNAVAILABLE: "service_unavailable",
  INTERNAL: "internal_error",
};

// 一致的错误响应体。code 为稳定机器码；detail 可选（人类可读，仅调试期透出）；
// meta 透传附加字段（如 retryAfterMs / status）。
export function errorBody(code, detail, meta) {
  const body = { ok: false, error: code };
  if (detail) body.detail = detail;
  if (meta && typeof meta === "object") Object.assign(body, meta);
  return body;
}

// 高敏键（小写匹配）：这些字段绝不该进日志，一律脱敏。
// 注意【不含 email】——email 常是合法域数据（如 DSR 台账 / 订阅记录需要它来履行），
// 脱敏会破坏其用途；高敏凭证类（token/cookie/secret…）则永不合法，必须脱敏。
const SENSITIVE_KEYS = [
  "cookie",
  "token",
  "password",
  "passwd",
  "secret",
  "apikey",
  "api_key",
  "authorization",
  "auth",
  "session",
  "sessionid",
];

// 递归脱敏 + 深拷贝 + 截断长字符串。返回可安全进日志的对象（绝不引用原对象）。
export function sanitizeLog(ctx, maxLen = 4000) {
  function walk(v) {
    if (v === null || typeof v !== "object") {
      return typeof v === "string" && v.length > maxLen
        ? v.slice(0, maxLen) + "…"
        : v;
    }
    if (Array.isArray(v)) return v.map(walk);
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      out[k] = SENSITIVE_KEYS.includes(k.toLowerCase()) ? "[redacted]" : walk(val);
    }
    return out;
  }
  return walk(ctx);
}

// 生成短 correlation id（前缀 + 时间 + 随机；可注入 rand 以确定性测试）。
export function correlationId(prefix = "evt", rand = Math.random) {
  return `${prefix}-${Date.now().toString(36)}-${rand().toString(36).slice(2, 8)}`;
}

// 构造 PII-free、带 correlationId + ts 的结构化日志记录；用给定 logger 输出，并返回记录。
// ctx 为普通对象时其字段并入记录；否则归入 data。logger 默认 console.log（可注入以测试 / 降级）。
// logger 接收【单个字符串】（前缀 + JSON 一行），便于测试捕获 + 自定义后端。
export function logStructured(event, ctx, opts = {}) {
  const logger = opts.logger || console.log;
  const safe = sanitizeLog(ctx);
  const record = { evt: event, cid: correlationId(opts.prefix), ts: new Date().toISOString() };
  if (safe && typeof safe === "object" && !Array.isArray(safe)) Object.assign(record, safe);
  else record.data = safe;
  logger("[evt] " + JSON.stringify(record));
  return record;
}
