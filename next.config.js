/** @type {import('next').NextConfig} */
// 架构：Cloudflare Pages（edge functions 跑在 Worker 运行时；通过 @cloudflare/next-on-pages）
// 静态页面 + API 路由一起部署到 Pages（wrangler pages deploy），非独立 wrangler deploy；
// 故无 Durable Object——全局限流需 Cloudflare 托管限流(WAF) 或第三方，见 lib/rateLimit.js 头注。
// 文档：https://developers.cloudflare.com/next-on-pages/

const nextConfig = {
  reactStrictMode: true,
  // 隐藏 X-Powered-By: Next.js 指纹（轻微信息泄漏；零功能影响）。
  poweredByHeader: false,
  // 不用 output: "export"，让 next-on-pages 处理
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "weacond.com" },
      { protocol: "https", hostname: "weacond-public.r2.cloudflarestorage.com" },
    ],
  },
  // 注意：headers() 仅在 next dev / next start 生效。生产 Cloudflare Pages 上
  // （@cloudflare/next-on-pages 不应用 headers()）边缘实际生效的事实来源是
  // public/_headers；两者策略一致性由 tests/nextConfig.test.mjs + tests/_headers.test.mjs 锁死。
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // HSTS：金融站 HTTPS 必备，强制浏览器对 weacond.com（含子域）仅走 HTTPS，
          // 防降级/中间人劫持。max-age=1 年；不加 preload（那是 Google HSTS 预加载清单的事，
          // 由运营方按需提交）。若 Cloudflare 边缘已设 HSTS，二者取并集不冲突。
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          // CSP（只报告模式）：*-Report-Only 形态——仅记录违规，【绝不拦截】，零破坏风险；
          // 作为上线安全基线。§0{ffff}：报告端点已落地 /api/csp-report（report-uri 接线，
          // 兼容传统 csp-report 与 reports+json 两格式），违规经 lib/cspReport.js 归一化后
          // 落 Cloudflare Logs（evt=csp_violation）。观察期攒够数据后，运营方可去掉
          // -Report-Only 升级为强执行（届时按报告收紧 script/style 的 'unsafe-inline'，
          // 并同步 tests/nextConfig.test.mjs 断言）。
          // 只接 report-uri 不接 report-to：Chromium+WebKit 都支持 report-uri，report-to
          // 仅 Chromium——前者覆盖面严格更大且无需新增 Reporting-Endpoints 头（最小变更）。
          // 基线覆盖：本站自身资源 + R2 图片 + 内联样式/脚本（FOUC + Tailwind）+
          // 任意 https/wss（行情/AI/分析上报）+ worker/blob（WebGPU/service worker）。
          {
            key: "Content-Security-Policy-Report-Only",
            value:
              "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; " +
              "img-src 'self' https://weacond.com https://weacond-public.r2.cloudflarestorage.com data:; " +
              "font-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
              "connect-src 'self' https: wss:; worker-src 'self' blob:; manifest-src 'self'; " +
              "report-uri /api/csp-report",
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
