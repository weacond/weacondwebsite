// lib/rateLimit.js — 共享限流原语（无状态运行时的务实降级）。
//
// 令牌桶：连续补充，per-key（通常客户端 IP）。Edge / 无状态运行时下桶为「每实例」
// 计数（非全局），冷启动 / 扩缩容会重置；用于防突发滥用与单体 / 本地部署。生产级
// 全局限流需接入共享存储（KV / Redis / Upstash 等）——本实现刻意零依赖、纯工厂。
//
// 【全局限流激活路径（架构性后续，非缺陷；当前为诚实的 per-isolate 降级）】
//   现状：~20 个写路由用本工厂的内存桶（per-isolate）。要真正跨实例全局限流，三选一：
//     A. Cloudflare 托管限流（WAF「Rate Limiting」）——边缘层、零代码，但需 CF 付费档
//        （Pro/Business）。最省事、最稳；推荐首选。
//     B. Durable Object 计数器——本栈可部署为 Worker（npx wrangler deploy .next-on-pages/
//        cloudflare-workers），DO 在 Workers 免费档含（state KV 1M 写/天）。但 next-on-pages
//        生成 wrangler.toml/入口，织入自定义 DO 复杂、易破坏构建；且需把 ~20 路由的同步
//        `check(ip)` 改为 `await check(ip)`（async 重构）。
//     C. 第三方（Upstash/Redis）——加一个外部依赖 + 月费。
//   结论：未开通共享存储前，任何「全局」实现都是死代码（与本次清除的 export const metadata
//   同类），故不提前加入。落地时优先 A（零代码）；B 适合高写入场景但成本/复杂度最高。
//
// 设计：
//   - makeLimiter(limitPerMin, now?)：每个 limiter 持有【独立】桶 Map（闭包内），
//     各 limiter 互不串扰；now 可注入（测试可确定性地推进时间验证补充）。
//   - getClientIp(req)：从 CF-Connecting-IP / x-forwarded-for 取 IP（与 errors.js 一致）。
//   - rateLimitResponse(res, rl)：把限流结果写成 429（带 Retry-After）并返回，路由直接 return。
//
// 单一事实源：lib/mcp/rateLimit.js 仅为向后兼容的 re-export 薄壳。

const MAX_BUCKETS = 20000; // 单 limiter 桶上限，超出即清空（简单 gc，Edge isolate 短命够用）

/**
 * 创建连续补充令牌桶。
 * @param {number} limitPerMin 每分钟允许的最大请求数（默认 120）
 * @param {() => number} [now] 时钟（默认 Date.now），可注入以测试时间补充
 * @returns {(key:string) => {ok:boolean, limit:number, remaining:number, retryAfterMs?:number}}
 */
export function makeLimiter(limitPerMin = 120, now = Date.now) {
  const rate = limitPerMin / 60000; // 令牌 / 毫秒
  const buckets = new Map(); // 闭包独立桶，各 limiter 互不干扰
  return function check(key) {
    const t = now();
    let b = buckets.get(key);
    if (!b) {
      b = { tokens: limitPerMin, ts: t };
      if (buckets.size >= MAX_BUCKETS) buckets.clear(); // 简单 gc
      buckets.set(key, b);
    }
    // 按流逝时间连续补充
    b.tokens = Math.min(limitPerMin, b.tokens + (t - b.ts) * rate);
    b.ts = t;
    if (b.tokens < 1) {
      const retryAfterMs = Math.ceil((1 - b.tokens) / rate);
      return { ok: false, limit: limitPerMin, remaining: 0, retryAfterMs };
    }
    b.tokens -= 1;
    return { ok: true, limit: limitPerMin, remaining: Math.floor(b.tokens) };
  };
}

// 提取客户端 IP（Cloudflare 提供 CF-Connecting-IP；本地 / 其他回退 x-forwarded-for；都无则匿名）。
export function getClientIp(req) {
  const h = (req && req.headers) || {};
  return h["cf-connecting-ip"] || h["x-forwarded-for"] || "anonymous";
}

// 把限流结果写成 429 响应（带 Retry-After）并返回，路由直接 return 即可。
export function rateLimitResponse(res, rl) {
  const retryAfterMs = rl && rl.retryAfterMs ? rl.retryAfterMs : 0;
  res.setHeader("Retry-After", String(Math.ceil(retryAfterMs / 1000) || 1));
  return res.status(429).json({
    error: "Too many requests, slow down",
    retryAfterMs,
  });
}
