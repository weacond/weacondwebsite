import "../styles/globals.css";
import { LanguageProvider } from "../contexts/LanguageContext";
import ErrorBoundary from "../components/ErrorBoundary";
import AccessibilityShell from "../components/AccessibilityShell";
import CookieConsent from "../components/CookieConsent";
import { useRouter } from "next/router";
import { useEffect } from "react";
import Head from "next/head";
import { track } from "../lib/analytics";
import { startWebVitals } from "../lib/webVitals.client";
import { readConsent, effectiveConsent } from "../lib/cookieConsent";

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
    <LanguageProvider>
      <AccessibilityShell />
      <CookieConsent />
      <Head>
        <link rel="manifest" href="/manifest.json" />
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
  );
}
