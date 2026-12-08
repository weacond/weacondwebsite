import "../styles/globals.css";
import { LanguageProvider } from "../contexts/LanguageContext";
import { ThemeProvider } from "../contexts/ThemeContext";
import ErrorBoundary from "../components/ErrorBoundary";
import AccessibilityShell from "../components/AccessibilityShell";
import CookieConsent from "../components/CookieConsent";
import { useRouter } from "next/router";
import { useEffect } from "react";
import Head from "next/head";
import { track } from "../lib/analytics";
import { startWebVitals } from "../lib/webVitals.client";
import { readConsent, effectiveConsent } from "../lib/cookieConsent";
import { Inter } from "next/font/google";

// 自托管 Inter（next/font：构建期下载 + 自托管 woff2，运行时零第三方请求；
// display:swap + 度量调整回退防 CLS）。此前 globals.css / tailwind.config 声明了
// Inter 但全站从未加载该字体（死引用，用户端实际落 system-ui）；现经 CSS 变量
// --font-inter 接通。注意：Next 14 禁止在 pages/_document.js 用 next/font，故字体类
// 挂在本文件 return 的外层 wrapper div 上（globals.css / tailwind.config 以
// var(--font-inter, system-ui) 引用，变量缺失时安全兜底 system-ui）。
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export default function App({ Component, pageProps }) {
  const router = useRouter();

  // PWA + Web Push registration
  useEffect(() => {
    if (
      "serviceWorker" in navigator &&
      process.env.NEXT_PUBLIC_USE_WEB_PUSH === "true"
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  // 轻量事件埋点：路由变化时上报 page_view（尊重 DNT + Cookie 同意，无采集器/未同意时静默）
  useEffect(() => {
    if (typeof window === "undefined") return;
    const dnt =
      navigator.doNotTrack === "1" ||
      navigator.doNotTrack === "yes";
    // 尊重 Cookie 同意：analytics 需用户同意（DNT 再压一层 opt-out）；默认关。
    const consent = effectiveConsent(readConsent(), { dnt });
    const payload = track("page_view", { path: router.pathname }, {
      dnt,
      disabled: !consent.analytics,
      url: router.asPath,
      now: () => Date.now(),
    });
    if (payload) {
      if (window.dataLayer) window.dataLayer.push(payload);
      if (process.env.NODE_ENV === "development") console.debug("[analytics]", payload.event);
    }
  }, [router.pathname, router.asPath]);

  // 核心网页指标(CWV)可观测：挂载一次采集 LCP/CLS/INP 经 /api/web-vitals 上报。
  // 与 page_view 同一套 consent 口径（尊重 DNT + Cookie 同意，默认关，符合隐私优先定位）。
  // 观测失败/不支持一律静默（见 lib/webVitals.client.js），绝不影响用户体验。
  useEffect(() => {
    if (typeof window === "undefined") return;
    const dnt =
      navigator.doNotTrack === "1" ||
      navigator.doNotTrack === "yes";
    const consent = effectiveConsent(readConsent(), { dnt });
    if (!consent.analytics || dnt) return; // 未同意 / DNT → 不上报
    startWebVitals();
  }, []);


  return (
    <div className={`${inter.variable} ${inter.className}`}>
    <ThemeProvider>
      <LanguageProvider>
      <AccessibilityShell />
      <CookieConsent />
      <Head>
        {/* 防闪烁：React 挂载前同步按 localStorage / prefers-color-scheme 决定 .dark，
            避免首帧先浅色后切深色的闪烁（SSR 首屏配色由本脚本兜底）。 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('weacond_theme')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme:dark)').matches);if(d){document.documentElement.classList.add('dark');}}catch(e){}})();",
          }}
        />
        <link rel="manifest" href="/manifest.json" />
        {/* Favicon：修复 Lighthouse best-practices 的 console 404（/favicon.ico 缺失）。
            用现有 PWA 图标，不新增二进制资产。 */}
        <link rel="icon" href="/icons/icon-192.png" type="image/png" />
        <meta name="theme-color" content="#4f46e5" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Weacond" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </Head>
      <ErrorBoundary>
        <Component {...pageProps} />
      </ErrorBoundary>
      </LanguageProvider>
    </ThemeProvider>
    </div>
  );
}
