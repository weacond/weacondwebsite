// workers/cron-alerts/index.js
// ────────────────────────────────────────────────────────────────────────────────────────
// 独立 Cloudflare Worker：按 Cron Trigger 定时 GET 主站的告警调度端点 /api/cron/alerts。
//
// 为什么需要它：Cloudflare **Pages 没有**「按 Cron 定时发一个外部 GET」的能力——
// Cron Trigger 是 **Cloudflare Workers** 的特性（Worker 上的 `scheduled()` 入口）。
// 主站 /api/cron/alerts 是 HTTP 路由，故由本 Worker 的 scheduled() 到点 fetch 它。
//
// 部署（三步）：
//   cd workers/cron-alerts
//   npx wrangler deploy                  # 建 Worker + 注册 [triggers] crons
//   npx wrangler secret put CRON_SECRET  # 值 = 主站的 ALERTS_CRON_SECRET（端点 ?token= 认它）
//   # 可选：npx wrangler secret put TARGET_URL   # 覆盖下面的默认主站 URL
//
// 鉴权：端点 lib/cronGuard.js 同时认 query ?token= 与 header x-cron-secret / Authorization: Bearer。
// 这里 query + header 双发（最稳）。密钥只进 Worker 的 env，绝不写进代码/URL。

export default {
  async scheduled(_controller, env, ctx) {
    const target = env.TARGET_URL || "https://weacondwebsite.pages.dev/api/cron/alerts";
    const token = env.CRON_SECRET;
    if (!token) {
      console.warn("[cron-alerts] CRON_SECRET 未设置，跳过本次触发（届时主站端点会是开放状态）");
      return;
    }
    // scheduled 事件没有 HTTP response；用 waitUntil 让 fetch 在事件返回后仍跑完。
    ctx.waitUntil(
      (async () => {
        try {
          const r = await fetch(`${target}?token=${encodeURIComponent(token)}`, {
            method: "GET",
            headers: { "x-cron-secret": token }, // query + header 双保险
          });
          const body = await r.text();
          console.log(`[cron-alerts] ${r.status} ${body.slice(0, 200)}`);
        } catch (e) {
          console.error("[cron-alerts] fetch 主站失败:", e && e.message ? e.message : e);
        }
      })(),
    );
  },

  // 保留 HTTP 入口：便于平台健康探测 / 手动验证；非调度用途，不做鉴权。
  async fetch() {
    return new Response(
      "cron-alerts worker: scheduled-only（由 Cron Trigger 触发，到点 GET 主站 /api/cron/alerts?token=…）",
      { status: 200 },
    );
  },
};