// lib/oauth.js — 第三方登录（OAuth）唯一事实来源（single source of truth）
//
// 背景（架构观察）：客户端 pages/login.js 直接用 @supabase/supabase-js 做认证，
// 真正生效的 OAuth 路径是 login.js 的 handleOAuth → signInWithOAuth → /auth/callback；
// /api/auth 的 oauth action 是契约守卫用的【休眠代理】。为避免两处"默认 provider 列表"
// 各自为政（曾 login.js 默认空、auth.js 默认 "google,github,apple" 不一致 → UI 藏按钮但
// API 仍放行），本模块提供单一真相：受支持 provider、显示名/图标、env 解析、跳转 URI、
// 配置引导。login.js / auth.js / 文档 / 测试 / checkDeploy 全部复用之。
//
// 设计：默认【不启用】任何第三方登录（NEXT_PUBLIC_OAUTH_PROVIDERS 缺省 = 空）。
// 未启用时 UI 不渲染按钮、API 返回明确 400——二者行为一致（优雅降级，绝不静默放行一个
// 尚未在 Supabase 配好凭证的 provider，那只会 400 且对用户无意义）。

// 受支持的 provider。每个都需先在 Supabase Dashboard → Authentication → Providers 配好
// 各自的 client 凭证才会真正可用（google/github/apple/twitter 为 Supabase 内置 provider）。
export const SUPPORTED_OAUTH_PROVIDERS = ["google", "github", "apple", "twitter"];

// 每个 provider 的显示名（中英）+ 图标 key（对应 login.js 内的 PROVIDER_ICONS）。
export const OAUTH_PROVIDER_NAMES = {
  google: { zh: "Google", en: "Google", icon: "google" },
  github: { zh: "GitHub", en: "GitHub", icon: "github" },
  apple: { zh: "Apple", en: "Apple", icon: "apple" },
  twitter: { zh: "X / Twitter", en: "X / Twitter", icon: "twitter" },
};

/**
 * 解析 NEXT_PUBLIC_OAUTH_PROVIDERS：逗号分隔 → 小写去空白 → 只保留受支持的 → 去重。
 * 缺省/空 → []（不启用）。纯函数，env 可注入（默认 process.env），便于单测。
 */
export function resolveOAuthProviders(env = process.env) {
  const raw = (env && env.NEXT_PUBLIC_OAUTH_PROVIDERS ? String(env.NEXT_PUBLIC_OAUTH_PROVIDERS) : "").trim();
  if (!raw) return [];
  const seen = new Set();
  const out = [];
  for (const p of raw.split(",")) {
    const norm = p.trim().toLowerCase();
    if (!norm || seen.has(norm)) continue;
    if (SUPPORTED_OAUTH_PROVIDERS.includes(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

/** 是否启用了任意第三方登录。 */
export function isOAuthEnabled(env = process.env) {
  return resolveOAuthProviders(env).length > 0;
}

/** 单个 provider 是否被允许 = 受支持集 ∩ 已启用集。空串/不支持 → false。 */
export function isProviderAllowed(provider, env = process.env) {
  const p = String(provider || "").trim().toLowerCase();
  if (!p) return false;
  return resolveOAuthProviders(env).includes(p);
}

/**
 * OAuth 回调跳转 URI = 站点根 + /auth/callback。
 * 无 NEXT_PUBLIC_SITE_URL 时返回相对路径（本地开发）；有则绝对路径（生产，必须与
 * Supabase/Google 后台填的 Redirect URI 完全一致，否则 OAuth 回跳被拒）。
 */
export function oauthRedirectUri(env = process.env) {
  const site = env && env.NEXT_PUBLIC_SITE_URL ? String(env.NEXT_PUBLIC_SITE_URL).replace(/\/+$/, "") : "";
  return site ? `${site}/auth/callback` : "/auth/callback";
}

/**
 * 配置引导（单一文案源，供 docs / 登录页 dev 提示 / checkDeploy 复用）。
 * 返回结构化对象，调用方按需取用；steps 为双语，按 lang 取字段。
 * redirectUri 取自 oauthRedirectUri（与 env 的 SITE_URL 同步）。
 */
export function oauthSetup(env = process.env) {
  const redirectUri = oauthRedirectUri(env);
  return {
    redirectUri,
    envVar: "NEXT_PUBLIC_OAUTH_PROVIDERS",
    enabled: isOAuthEnabled(env),
    providers: resolveOAuthProviders(env),
    steps: [
      {
        zh: "① 在 Google Cloud Console 建 OAuth 2.0 客户端（Web），拿到 Client ID 与 Client Secret。",
        en: "① Create an OAuth 2.0 client (Web) in Google Cloud Console; copy the Client ID and Client Secret.",
      },
      {
        zh: "② 进入 Supabase Dashboard → Authentication → Providers → Google，粘贴 Client ID/Secret 并保存、启用。",
        en: "② In Supabase Dashboard → Authentication → Providers → Google, paste the Client ID/Secret, save and enable.",
      },
      {
        zh: `③ 把 Redirect URI 设为「${redirectUri}」（必须与站点根 + /auth/callback 完全一致，否则回跳被拒）。`,
        en: `③ Set the Redirect URI to "${redirectUri}" (must exactly match your site root + /auth/callback, or the redirect is rejected).`,
      },
      {
        zh: "④ 在 .env.local 与 CI 密钥里设 NEXT_PUBLIC_OAUTH_PROVIDERS=google（或 google,github,apple）。",
        en: "④ Set NEXT_PUBLIC_OAUTH_PROVIDERS=google (or google,github,apple) in .env.local and CI secrets.",
      },
      {
        zh: "⑤ 重新构建/部署：登录页即出现「使用 Google 登录」按钮；未配则该按钮不渲染（优雅降级，二者一致）。",
        en: "⑤ Rebuild/redeploy: the \"Continue with Google\" button then appears; unconfigured it stays hidden (graceful degradation, consistent across UI and API).",
      },
    ],
  };
}
