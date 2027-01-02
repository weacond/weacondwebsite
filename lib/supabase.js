import { createClient } from "@supabase/supabase-js";

/**
 * Supabase 客户端 — 用户认证 + 数据库
 *
 * 环境变量（.env.local）：
 *   NEXT_PUBLIC_SUPABASE_URL      — 项目 URL，例如 https://xxxx.supabase.co
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY — 匿名 public key
 *   SUPABASE_SERVICE_ROLE_KEY     — 服务端专用（仅 API routes 使用，不要暴露给前端）
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// PGRST125 防线（"Invalid path specified in request URL"，PostgREST 404）：
// 若 URL 误带 /rest/v1、/auth/v1、/storage/v1、/realtime/v1 等服务后缀或尾斜杠/空白，
// supabase-js 会拼出 .../rest/v1/auth/v1/token 这类错路径打到 PostgREST，
// 登录/注册界面会原样显示该英文报错（生产实测出现过：用户旧 bundle 时代 secret 带后缀）。
// 仅在传给 createClient 前归一化，不改 env 原值。纯函数，便于单测。
export function sanitizeSupabaseUrl(raw) {
  if (!raw) return raw;
  let u = String(raw).trim().replace(/\/+$/, "");
  u = u.replace(/\/(rest|auth|storage|realtime)\/v1$/i, "");
  return u;
}
const supabaseUrl = sanitizeSupabaseUrl(url);

let supabaseClient = null;

// 测试注入点：仅测试代码可设置一个假 service client，使 API 路由的 Supabase 依赖分支
// （如"付费书未购买 → 403 拒绝访问"）可被无网络单元测试覆盖。生产环境从不设置，
// 默认 null，getSupabaseServiceClient 行为与原先完全一致（零改变）。
let __testServiceClient = null;
export function __setTestServiceClient(client) {
  __testServiceClient = client;
}

// 客户端：带登录态的 fetch 头（Authorization: Bearer <access_token>）。
// 背景（根因 #4）：浏览器 supabase-js 把 session 持久化在 localStorage、不写 cookie，
// 服务端 resolveEmail 读 cookie 永远拿不到身份 → 所有身份端点（/api/purchases、
// /api/ebook-content、/api/download、/api/subscription-status、/api/manage-subscription）
// 对真实登录用户一律 401。这里从当前 session 取 token 放进 Authorization 头；
// 服务端仍经 auth.getUser 验证（lib/resolveEmail.js），安全不变量不变。
// 每次调用都 getSession() 取最新 token（access token 会轮换/过期，不可缓存）。
export async function getAuthFetchHeaders() {
  if (typeof window === "undefined") return {};
  try {
    const client = getSupabaseClient();
    if (!client) return {};
    const { data } = await client.auth.getSession();
    const token = data && data.session && data.session.access_token;
    return token ? { Authorization: "Bearer " + token } : {};
  } catch {
    return {};
  }
}

// 测试注入点（与 service client 同款）：仅测试代码可设置一个假【用户】client，使 /api/auth 的
// 动作分发分支（signup/login/oauth 的 400 路径等）可被无网络单元测试覆盖。生产恒为 null，
// getSupabaseClient 行为与原先完全一致（零改变）。
let __testUserClient = null;
export function __setTestUserClient(client) {
  __testUserClient = client;
}

export function getSupabaseClient() {
  if (__testUserClient) return __testUserClient; // 测试注入优先，生产恒 null
  if (!url || !anonKey) {
    console.warn(
      "Supabase env vars not set. Auth features will be unavailable.",
    );
    return null;
  }
  if (!supabaseClient) {
    supabaseClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storage: typeof window !== "undefined" ? window.localStorage : undefined,
      },
    });
  }
  return supabaseClient;
}

/**
 * 服务端专用（API routes 中使用）
 */
export function getSupabaseServiceClient() {
  // 测试注入优先：仅在测试显式设置时生效，生产环境恒为 null，走下方原逻辑。
  if (__testServiceClient) return __testServiceClient;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
}