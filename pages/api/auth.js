export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// Supabase Auth API — 用户注册/登录代理
// 支持邮箱+密码、OAuth 占位

import { getSupabaseClient } from "../../lib/supabase.js";
import { resolveOAuthProviders, isProviderAllowed, oauthRedirectUri } from "../../lib/oauth.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";

// 惰性限流器：登录/注册是撞库 / 暴力破解重灾区，默认 10/min（登录频次低，远低于可被恶意爆破的量），
// 可经 AUTH_RATE_LIMIT_PER_MIN 调整。模式与 /api/checkout 一致。
let _limiter;
function getAuthLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.AUTH_RATE_LIMIT_PER_MIN) || 10);
  return _limiter;
}

// 安全：写入 Supabase user_metadata 的字段白名单——丢弃客户端任意注入字段。
// 仅放行无害展示字段；【排除 role/isAdmin 等】，防未来若有人改读 metadata 判角色导致越权。
//（/api/auth 当前为休眠代理，此处为纵深防御。）
const METADATA_WHITELIST = new Set(["name", "locale", "plan", "company", "title"]);
function pickMetadata(rest) {
  if (!rest || typeof rest !== "object") return undefined;
  // 兼容前端 data: { ... } 嵌套结构（login.js 发 options.data）
  const source = rest.data && typeof rest.data === "object" ? rest.data : rest;
  const picked = {};
  for (const k of METADATA_WHITELIST) {
    const v = source[k];
    if (typeof v === "string" && v.length > 0 && v.length <= 200) picked[k] = v;
  }
  return Object.keys(picked).length ? picked : undefined;
}

// 认证错误一律回【通用】文案：绝不把 Supabase 原文（如 "User already registered"）透给客户端——
// 它会暴露「该邮箱是否已注册 / 登录是否成功」，可被用于用户枚举；真实错误仅落服务端日志供排障。
function authError(res, action, error) {
  console.error(`Auth ${action} error:`, error && error.message);
  return res.status(400).json({ error: "Authentication failed" });
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：防撞库 / 暴力破解（置于 503 前，确保端点始终被限流）
  const rl = getAuthLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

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
          options: { data: pickMetadata(rest) }, // 仅白名单字段进 user_metadata
        });
        if (error) return authError(res, "signup", error);
        res.status(200).json({ user: data.user, session: data.session });
        break;
      }

      case "login": {
        const { data, error } = await client.auth.signInWithPassword({
          email,
          password,
        });
        if (error) return authError(res, "login", error);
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
        if (error) return authError(res, "oauth", error);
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