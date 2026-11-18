// lib/mcp/rateLimit.js — 向后兼容薄壳。
//
// 限流原语已统一到 ../rateLimit.js（单一事实源）。mcp.js 仍从本文件 import
// makeLimiter，签名一致（makeLimiter(limitPerMin, now?) => check(key)），行为不变。
// _debugSize 已无引用，故不再导出。

export { makeLimiter } from "../rateLimit.js";

