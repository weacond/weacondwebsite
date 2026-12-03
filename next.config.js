/** @type {import('next').NextConfig} */
// 架构：Cloudflare Pages（edge functions 跑在 Worker 运行时；通过 @cloudflare/next-on-pages）
// 静态页面 + API 路由一起部署到 Pages（wrangler pages deploy），非独立 wrangler deploy；
// 故无 Durable Object——全局限流需 Cloudflare 托管限流(WAF) 或第三方，见 lib/rateLimit.js 头注。
// 文档：https://developers.cloudflare.com/next-on-pages/

const nextConfig = {
  reactStrictMode: true,
  // 不用 output: "export"，让 next-on-pages 处理
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "weacond.com" },
      { protocol: "https", hostname: "weacond-public.r2.cloudflarestorage.com" },
    ],
  },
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
          // CSP（只报告模式）：当前站点未配 CSP 报告端点，故先用 *-Report-Only 形态——
          // 仅记录违规到浏览器控制台，【绝不拦截】，零破坏风险；作为上线安全基线。
          // 运营方接入报告端点（如 /api/csp-report）并观察一段后，可去掉 -Report-Only
          // 升级为强执行（届时需按报告收紧 script/style 的 'unsafe-inline'）。
          // 基线覆盖：本站自身资源 + R2 图片 + 内联样式/脚本（FOUC + Tailwind）+
          // 任意 https/wss（行情/AI/分析上报）+ worker/blob（WebGPU/service worker）。
          {
            key: "Content-Security-Policy-Report-Only",
            value:
              "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; " +
              "img-src 'self' https://weacond.com https://weacond-public.r2.cloudflarestorage.com data:; " +
              "font-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
              "connect-src 'self' https: wss:; worker-src 'self' blob:; manifest-src 'self'",
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
