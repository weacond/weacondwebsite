// PWA Service Worker — 缓存策略 + 智能离线信号缓存
// 决策口径与 lib/pwa.js 一致（单一事实源）；SW 无法 import ESM，故此处内联等价实现，
// 由 tests/pwaCache.test.mjs 保证两处不漂移。
const CACHE_NAME = "weacond-v1";
// 行情/信号单独缓存：network-first + 短 TTL（在线取新，离线/失败回退最后已知值）。
const SIGNAL_CACHE = "weacond-signals-v1";
const SIGNAL_TTL_MS = 60 * 1000;
const ASSETS_TO_CACHE = ["/", "/ebooks", "/pricing", "/about", "/terms", "/privacy"];
// 离线且无缓存的双语提示页（带样式；仍 503：语义诚实=确实无该页缓存）。
const OFFLINE_HTML = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Weacond · Offline 离线</title><body style="font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#f8fafc;color:#0f172a;margin:0"><div style="max-width:24rem;text-align:center;padding:1rem"><h1 style="font-size:1.25rem;margin:0 0 .5rem">离线 · Offline</h1><p style="font-size:.875rem;color:#475569;margin:0 0 1rem">当前网络不可用，且该页无缓存。已缓存页面（首页/电子书/定价/关于等）仍可打开。<br/>Network unavailable and no cached copy for this page. Cached pages (home, ebooks, pricing, about…) still work.</p><a href="/" style="font-size:.875rem;color:#4f46e5">返回首页 · Back home</a></div></body></html>`;
// 行情/信号接口（断网也要有「最后已知值」而非报错）；与 lib/pwa.js isMarketData 一致。
function isMarketData(reqUrl) {
  return reqUrl.includes("/api/marketdata") || reqUrl.includes("/api/signals");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
});

self.addEventListener("activate", (event) => {
  // 保留 app-shell + 信号两个缓存，清理其余旧版本缓存
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME && k !== SIGNAL_CACHE).map((k) => caches.delete(k))
      )
    )
  );
});

self.addEventListener("fetch", (event) => {
  // 非 GET 不缓存（与 lib/pwa.js cacheStrategyFor 一致）
  if (event.request.method !== "GET") return;

  // 行情/信号：network-first + 短 TTL。在线取新(并写入 SIGNAL_CACHE)；
  // 离线/失败回退最后已知值(标 x-sw-stale 供 UI 显示「X 秒前」)；都无则 503，绝不静默吞掉。
  if (isMarketData(event.request.url)) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok) {
            caches.open(SIGNAL_CACHE).then((cache) => cache.put(event.request, res.clone()));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) {
            const headers = new Headers(cached.headers);
            headers.set("x-sw-stale", "1");
            return new Response(cached.body, { status: 200, statusText: "OK (stale)", headers });
          }
          return new Response(JSON.stringify({ error: "offline-no-cache" }), {
            status: 503,
            headers: { "content-type": "application/json" },
          });
        })
    );
    return;
  }

  // 页面 / app-shell：stale-while-revalidate（先回旧、后台刷新）；
  // 修复旧 bug：离线且无缓存时不再让 fetch 的 rejection 直接冒泡给用户，回 503 兜底。
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request)
        .then((res) => {
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, res.clone()));
          return res;
        })
        .catch(() => cached || new Response(OFFLINE_HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } }));
      // 离线且无缓存：不再回裸字符串 "Offline" —— 给带样式的双语提示页（仍 503，语义诚实：
      // 确实没有该页缓存）。已缓存 app-shell 页面不受影响。
      return cached || fetchPromise;
    })
  );
});

// ── Web Push：价格告警 / 信号通知 ────────────────────────────────────────
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? JSON.parse(event.data.text()) : {};
  } catch {
    payload = { title: "Weacond", body: "新通知" };
  }
  const title = payload.title || "Weacond";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || "你设置的条件已触发",
      icon: payload.icon || "/icons/icon-192.png",
      // badge 复用 192：仓库无 72px 资产（旧引用 /icons/icon-72.png 不存在 → 通知 badge 404）。
      // 引用存在性由 scripts/checkPwa.mjs 门禁（sw.js 引用的 /icons/*.png 必须真实在场）。
      badge: payload.badge || "/icons/icon-192.png",
      tag: payload.tag || "weacond-alert",
      data: payload.url ? { url: payload.url } : {},
    })
  );
});

// 点击通知 → 聚焦已打开的对应页面，否则新开
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    clients.matchAll({ type: "window" }).then((list) => {
      for (const c of list) {
        if (c.url.indexOf(url) !== -1) {
          c.focus();
          return;
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});