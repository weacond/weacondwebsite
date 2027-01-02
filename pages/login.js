/**
 * 登录页面 — 使用 Supabase Auth
 * 邮箱 + 密码（简单模式），未来可加 OAuth
 *
 * 性能：getSupabaseClient 不再顶部静态导入（会经 lib/supabase.js 模块链急加载
 * @supabase/supabase-js ~63kB 到首屏），改为在 handleLogin/handleSignup 提交时
 * 动态 import("../lib/supabase.js")，使 supabase-js 分包仅在用户提交时才拉取。
 */
import Navbar from "../components/Navbar";
import { useLanguage } from "../contexts/LanguageContext";
import { useState } from "react";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import { useRouter } from "next/router";
import { resolveOAuthProviders, OAUTH_PROVIDER_NAMES, oauthRedirectUri } from "../lib/oauth.js";
import { trackEvent } from "../lib/analytics.client";


export default function LoginPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // 邮箱确认流提示（Supabase mailer_autoconfirm=false 时注册/登录会走确认邮件分支）。
  // notice 为面向用户的指引文案；showResend 控制"重发确认邮件"按钮是否渲染。
  const [notice, setNotice] = useState("");
  const [showResend, setShowResend] = useState(false);
  // 第三方登录未启用时的 dev 引导是否渲染：仅 next dev 下为 true（生产构建为 false，终端用户看不到）。
  const isDev = process.env.NODE_ENV === "development";

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    setShowResend(false);

    // 延迟加载 supabase 客户端：仅在提交时拉取 supabase-js 分包，减小首屏体积。
    // import 必须在 try 内：旧缓存导致 chunk 失效时否则是静默无反应（点击按钮无任何反馈）。
    try {
      const { getSupabaseClient } = await import("../lib/supabase.js");
      const client = getSupabaseClient();
      if (!client) {
        // Supabase 未配置时的降级：localStorage 模拟登录
        localStorage.setItem("weacond_user", JSON.stringify({
          email,
          name: email.split("@")[0],
          plan: "free",
        }));
        router.push("/dashboard");
        return;
      }

      const { _data, error: supaErr } = await client.auth.signInWithPassword({
        email,
        password,
      });
      if (supaErr) throw supaErr;
      router.push("/dashboard");
    } catch (err) {
      // 邮箱未确认（Supabase 确认流开启时）：给明确指引 + 重发入口，而非裸报错。
      if (/email not confirmed/i.test(err.message || "")) {
        setNotice(L.notConfirmed);
        setShowResend(true);
      } else {
        setError(err.message || L.loginFailed);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    setShowResend(false);

    // 延迟加载 supabase 客户端：仅在提交时拉取 supabase-js 分包，减小首屏体积。
    // import 必须在 try 内：旧缓存导致 chunk 失效时否则是静默无反应。
    try {
      const { getSupabaseClient } = await import("../lib/supabase.js");
      const client = getSupabaseClient();
      if (!client) {
        localStorage.setItem("weacond_user", JSON.stringify({
          email,
          name: email.split("@")[0],
          plan: "free",
          trialStart: new Date().toISOString(),
          trialEnd: new Date(Date.now() + 3 * 86400000).toISOString(),
        }));
        trackEvent("signup", { channel: "local" }); // §0x 转化(north-star):休眠回退也算转化,channel 区分(PII-free)
        router.push("/dashboard");
        return;
      }

      const { data, error: supaErr } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { name: email.split("@")[0] },
        },
      });
      if (supaErr) throw supaErr;
      trackEvent("signup", { channel: "supabase" }); // §0x 转化(north-star):真注册成功
      // Supabase 开启邮箱确认时（mailer_autoconfirm=false）注册成功但无 session：
      // 不能假跳 dashboard（用户会看到未登录态、误以为注册失败），改为明确指引。
      if (data && data.session) {
        router.push("/dashboard");
      } else {
        setNotice(L.confirmSent);
        setShowResend(true);
      }
    } catch (err) {
      setError(err.message || L.signupFailed);
    } finally {
      setLoading(false);
    }
  };

  // 重发确认邮件：未确认登录/注册后无 session 时使用（client.auth.resend 仅用 anon key）。
  const handleResend = async () => {
    setLoading(true);
    setError("");
    try {
      const { getSupabaseClient } = await import("../lib/supabase.js");
      const client = getSupabaseClient();
      if (!client) throw new Error(L.loginFailed);
      const { error: supaErr } = await client.auth.resend({
        type: "signup",
        email,
      });
      if (supaErr) throw supaErr;
      setNotice(L.resendSent);
    } catch (err) {
      setError(err.message || L.loginFailed);
    } finally {
      setLoading(false);
    }
  };

  // OAuth 登录（Google / GitHub / Apple 等）：provider 列表/显示名/跳转 URI 全部来自
  // lib/oauth.js（单一事实来源，与 /api/auth 的 oauth action 一致）。未配置时不渲染按钮
  // （优雅降级）。沿用动态 import 保持 supabase-js 分包按需加载。
  const oauthProviders = resolveOAuthProviders();

  const handleOAuth = async (provider) => {
    setLoading(true);
    setError("");
    setNotice("");
    setShowResend(false);
    try {
      const { getSupabaseClient } = await import("../lib/supabase.js");
      const client = getSupabaseClient();
      if (!client) {
        // Supabase 未配置时的降级：模拟 OAuth 登录（与邮箱登录一致，仅本地演示）
        localStorage.setItem("weacond_user", JSON.stringify({
          email: `oauth-${provider}@weacond.local`,
          name: `${provider} user`,
          plan: "free",
        }));
        router.push("/dashboard");
        return;
      }
      const { error: supaErr } = await client.auth.signInWithOAuth({
        provider,
        options: { redirectTo: oauthRedirectUri() },
      });
      if (supaErr) throw supaErr;
      // signInWithOAuth 会跳转到 provider 授权页；未抛错即视为已发起跳转。
    } catch (err) {
      setError(err.message || L.oauthFailed);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="noindex, nofollow" />
        <SeoHead title={L.title} description={L.subtitle} path="/login" />

      </Head>
      <Navbar />
      <div className="w-full max-w-md mt-24">
        <div className="bg-white rounded-2xl shadow-lg border border-slate-100 p-8">
          <h1 className="text-2xl font-bold text-center mb-2">{L.title}</h1>
          <p className="text-center text-slate-500 text-sm mb-6">{L.subtitle}</p>

          {notice && (
            <div className="bg-amber-50 text-amber-800 text-sm px-4 py-3 rounded-lg mb-4">
              <p>{notice}</p>
              {showResend && (
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={loading}
                  className="mt-2 text-amber-900 underline font-medium disabled:opacity-50"
                >
                  {L.resend}
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="bg-red-50 text-red-700 text-sm px-4 py-3 rounded-lg mb-4">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 mb-1">
                {L.email}
              </label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-sm"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1">
                {L.password}
              </label>
              <input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-sm"
                placeholder="••••••••"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-lg transition-colors disabled:opacity-50"
            >
              {loading ? L.loading : L.login}
            </button>
          </form>

          <div className="my-4 flex items-center">
            <div className="flex-1 border-t border-slate-200" />
            <span className="px-3 text-xs text-slate-400">{L.or}</span>
            <div className="flex-1 border-t border-slate-200" />
          </div>

          <form onSubmit={handleSignup} className="space-y-4">
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-white hover:bg-slate-50 text-indigo-600 font-semibold py-2.5 rounded-lg border border-indigo-200 transition-colors disabled:opacity-50"
            >
              {L.signup}
            </button>
          </form>

          {oauthProviders.length > 0 && (
            <>
              <div className="my-4 flex items-center">
                <div className="flex-1 border-t border-slate-200" />
                <span className="px-3 text-xs text-slate-400">{L.oauthOr}</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>
              <div className="grid grid-cols-1 gap-2">
                {oauthProviders.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleOAuth(p)}
                    disabled={loading}
                    aria-label={`${L.oauthPrefix} ${OAUTH_PROVIDER_NAMES[p]?.[lang] || p}`}
                    className="flex items-center justify-center gap-2 w-full bg-white hover:bg-slate-50 text-slate-700 font-medium py-2.5 rounded-lg border border-slate-200 transition-colors disabled:opacity-50"
                  >
                    {PROVIDER_ICONS[p] || null}
                    {L.oauthPrefix} {OAUTH_PROVIDER_NAMES[p]?.[lang] || p}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* 第三方登录未启用时的 dev 引导：仅 next dev 下渲染（生产构建 NODE_ENV=production
              不渲染，面向终端用户保持干净）；指向 Supabase 配置步骤，便于开发者一键接通。 */}
          {oauthProviders.length === 0 && isDev && (
            <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-500">
              <p className="font-medium text-slate-600 mb-1">{L.oauthDisabledTitle}</p>
              <p>{L.oauthDisabledNote}</p>
            </div>
          )}

          <p className="mt-6 text-center text-xs text-slate-400">
            {L.trialNote}
          </p>
        </div>
      </div>
    </div>
  );
}

const zh = {
  title: "登录 Weacond",
  subtitle: "登录后获取 3 天高级体验",
  email: "邮箱",
  password: "密码",
  login: "登录",
  signup: "注册新账户",
  or: "或",
  trialNote: "注册即享 3 天免费体验高级功能",
  loginFailed: "登录失败，请检查邮箱和密码",
  signupFailed: "注册失败，邮箱可能已注册",
  confirmSent: "注册成功！确认邮件已发送，请查收收件箱（含垃圾邮件文件夹），点击链接后返回登录。",
  notConfirmed: "邮箱尚未确认。请查收确认邮件（含垃圾邮件文件夹），点击其中的链接后登录；也可重发确认邮件。",
  resend: "重发确认邮件",
  resendSent: "确认邮件已重发，请查收收件箱（含垃圾邮件文件夹）。",
  oauthPrefix: "使用",
  oauthOr: "第三方登录",
  oauthFailed: "第三方登录失败，请重试",
  oauthDisabledTitle: "第三方登录未启用",
  oauthDisabledNote: "在 .env.local 设 NEXT_PUBLIC_OAUTH_PROVIDERS=google 并在 Supabase Dashboard → Authentication → Providers 配好 Google（Client ID/Secret + Redirect URI，详见 docs/plans/OAUTH_GOOGLE.md），重启后按钮即出现。",
  loading: "处理中...",
};

const en = {
  title: "Sign In to Weacond",
  subtitle: "Sign in to get 3 days of premium trial",
  email: "Email",
  password: "Password",
  login: "Sign In",
  signup: "Create Account",
  or: "or",
  trialNote: "New users get 3 days free premium trial",
  loginFailed: "Login failed. Check your email and password.",
  signupFailed: "Sign up failed. Email may already be registered.",
  confirmSent: "Account created! A confirmation email was sent — check your inbox (and spam folder), click the link, then sign in.",
  notConfirmed: "Email not confirmed yet. Check the confirmation email (and spam folder), click the link inside, then sign in — or resend it below.",
  resend: "Resend confirmation email",
  resendSent: "Confirmation email resent. Check your inbox (and spam folder).",
  oauthPrefix: "Continue with",
  oauthOr: "Sign in with",
  oauthFailed: "OAuth sign-in failed. Please try again.",
  oauthDisabledTitle: "Third-party sign-in is disabled",
  oauthDisabledNote: "Set NEXT_PUBLIC_OAUTH_PROVIDERS=google in .env.local and configure the Google provider under Supabase Dashboard → Authentication → Providers (Client ID/Secret + Redirect URI; see docs/plans/OAUTH_GOOGLE.md); the button then appears on restart.",
  loading: "Processing...",
};

// 第三方登录品牌图标（内联 SVG，18×18，无外部依赖）。key 与 OAUTH_PROVIDER_NAMES.icon 对齐；
// 仅展示 lib/oauth.js 的 SUPPORTED_OAUTH_PROVIDERS 中、且被 NEXT_PUBLIC_OAUTH_PROVIDERS 启用的。
const PROVIDER_ICONS = {
  google: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/>
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"/>
      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z"/>
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"/>
    </svg>
  ),
  github: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.55v-2c-3.2.7-3.87-1.54-3.87-1.54-.53-1.35-1.28-1.71-1.28-1.71-1.05-.73.08-.71.08-.71 1.16.08 1.77 1.2 1.77 1.2 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.4-5.25 5.69.41.36.78 1.06.78 2.14v3.17c0 .3.21.66.8.55A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5z"/>
    </svg>
  ),
  apple: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M16.36 12.94c-.02-2.02 1.65-2.99 1.72-3.04-.94-1.37-2.4-1.56-2.92-1.58-1.24-.13-2.42.73-3.05.73-.63 0-1.6-.71-2.63-.69-1.35.02-2.6.79-3.29 2-1.41 2.43-.36 6.03 1.01 7.99.67.96 1.46 2.03 2.5 1.99 1.01-.04 1.4-.65 2.62-.65 1.22 0 1.57.65 2.64.63 1.09-.02 1.78-1 2.45-1.95.78-1.1 1.1-2.16 1.12-2.21-.02-.01-2.15-.83-2.17-3.29zM14.4 6.9c.55-.67.93-1.6.83-2.53-.8.03-1.77.53-2.35 1.2-.52.59-.97 1.53-.85 2.44.9.07 1.81-.46 2.37-1.11z"/>
    </svg>
  ),
  twitter: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.41l-5.8-7.58-6.64 7.58H.46l8.6-9.83L0 1.15h7.59l5.24 6.93 6.07-6.93zm-1.29 19.5h2.04L6.49 3.24H4.3L17.61 20.65z"/>
    </svg>
  ),
};