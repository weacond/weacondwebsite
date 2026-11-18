export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// Supabase Auth API — 用户注册/登录代理
// 支持邮箱+密码、OAuth 占位

import { getSupabaseClient } from "../../lib/supabase.js";
import { resolveOAuthProviders, isProviderAllowed, oauthRedirectUri } from "../../lib/oauth.js";

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const client = getSupabaseClient();
  if (!client) {
    return res.status(503).json({ error: "Auth not configured" });
  }

  const { action, email, password, ...rest } = await readJsonBody(req);

  try {
    switch (action) {
      case "signup": {
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: { data: rest },
        });
        if (error) return res.status(400).json({ error: error.message });
        res.status(200).json({ user: data.user, session: data.session });
        break;
      }

      case "login": {
        const { data, error } = await client.auth.signInWithPassword({
          email,
          password,
        });
        if (error) return res.status(400).json({ error: error.message });
        res.status(200).json({ user: data.user, session: data.session });
        break;
      }

      case "logout": {
        await client.auth.signOut();
        res.status(200).json({ ok: true });
        break;
      }

      case "oauth": {
        // OAuth（Google / GitHub / Apple 等）：provider 列表来自 lib/oauth.js（与登录页一致，
        // 单一事实来源）。默认【不启用】——必须 NEXT_PUBLIC_OAUTH_PROVIDERS 显式配置且已在
        // Supabase 配好凭证。未启用时返回明确 400，绝不静默放行一个无凭证的 provider
        // （那只会 400 且对用户无意义）。
        const providers = resolveOAuthProviders();
        const provider = String(rest.provider || "").trim().toLowerCase();
        if (!providers.length) {
          return res.status(400).json({
            error: "No OAuth providers configured. Set NEXT_PUBLIC_OAUTH_PROVIDERS (e.g. google) and configure it in Supabase.",
          });
        }
        if (!isProviderAllowed(provider, process.env)) {
          return res.status(400).json({ error: `OAuth provider not allowed. Allowed: ${providers.join(", ")}` });
        }
        const redirectTo = oauthRedirectUri();
        const { data, error } = await client.auth.signInWithOAuth({
          provider,
          options: { redirectTo },
        });
        if (error) return res.status(400).json({ error: error.message });
        res.status(200).json({ provider, redirectTo, url: data.url });
        break;
      }

      default:
        return res.status(400).json({ error: "Unknown action" });
    }
  } catch (err) {
    console.error("Auth error:", err);
    res.status(500).json({ error: "Auth failed" });
  }
}