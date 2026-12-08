/**
 * 客户端购买助手 — 把"购买"按钮接到 Stripe Checkout
 * 用法：import { buyBook } from "../../lib/checkoutClient";
 *       <button onClick={() => buyBook("equity-pricing")} />
 *
 * 流程：取邮箱（优先登录态 Supabase session，否则弹窗询问）
 *       → POST /api/checkout → 拿到 Stripe URL → 跳转。
 *       Stripe 会再次核对邮箱，webhook 负责写入 Supabase purchases。
 *
 * 注意：本文件仅在前端运行；导入的 getSupabaseClient 未配置时会返回 null，
 *       自动降级到弹窗询问邮箱，因此本地未配 Supabase 也能跑通购买演示。
 */

import { getSupabaseClient } from "./supabase.js";

// 纯函数:邮箱来源优先级 + 归一。browser resolveEmail 只负责「采集三级来源」,决策(优先级/归一/短路)
// 全在此——可无浏览器/无网络单测,锁定「购买绑定哪个邮箱」这条资金相关路径(§0t 同款:纯原语 + __test 缝)。
//   优先级:登录态 session > 本地缓存 > 弹窗,命中即返回。
//   归一:session 原样返回(Supabase 已存小写);本地缓存与弹窗结果做 trim + 小写。
//   短路:prompt 为 thunk,仅前两级都未命中才调用(绝不向已登录/已缓存用户弹框)。
export function resolveEmailFromSources({ sessionEmail, storedEmail, prompt } = {}) {
  if (sessionEmail) return String(sessionEmail);
  const stored = storedEmail ? String(storedEmail).trim().toLowerCase() : null;
  if (stored) return stored;
  const prompted = typeof prompt === "function" ? prompt() : null;
  if (prompted) return String(prompted).trim().toLowerCase();
  return null;
}

async function resolveEmail(lang) {
  // 1. 登录态:Supabase session(已登录用户)——原样取,归一交给 resolveEmailFromSources
  let sessionEmail;
  try {
    const client = getSupabaseClient();
    if (client) {
      const { data } = await client.auth.getSession();
      sessionEmail = data?.session?.user?.email;
    }
  } catch {}

  // 2. 本地降级:localStorage 里的 weacond_user
  let storedEmail;
  try {
    const raw = localStorage.getItem("weacond_user");
    if (raw) {
      const u = JSON.parse(raw);
      storedEmail = u?.email;
    }
  } catch {}

  // 3. 弹窗为最后兜底(仅前两级都未命中才弹;SSR 无 window → 返回 null,绝不抛)
  const label =
    lang === "en"
      ? "Enter the email to receive this book (purchase will be tied to it):"
      : "请输入接收本书的邮箱（购买将绑定此邮箱）：";
  const promptFn = () => (typeof window !== "undefined" ? window.prompt(label, "") : null);
  return resolveEmailFromSources({ sessionEmail, storedEmail, prompt: promptFn });
}

/**
 * 发起购买
 * @param {string} slug        书籍 slug 或 "bundle-all"
 * @param {{ titleCn?:string, titleEn?:string }} [meta]
 * @returns {Promise<boolean>}  是否成功发起跳转
 */
export async function buyBook(slug, _meta = {}) {
  if (!slug) return false;
  const lang =
    (typeof window !== "undefined" && localStorage.getItem("weacond_lang")) || "zh";

  const email = await resolveEmail(lang);
  if (!email) {
    if (typeof window !== "undefined")
      alert(lang === "en" ? "Purchase cancelled." : "已取消购买。");
    return false;
  }

  try {
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookSlug: slug, email }),
      credentials: "include",
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const msg = err.error || (lang === "en" ? "Checkout failed" : "创建支付失败");
      alert(
        (lang === "en" ? "Payment error: " : "支付错误：") + msg + " (HTTP " + res.status + ")",
      );
      return false;
    }

    const { url } = await res.json();
    if (!url) {
      alert(lang === "en" ? "No checkout URL returned." : "未返回支付链接。");
      return false;
    }
    window.location.href = url;
    return true;
  } catch (e) {
    alert((lang === "en" ? "Network error: " : "网络错误：") + (e && e.message ? e.message : e));
    return false;
  }
}

// 测试缝:导出纯决策原语 resolveEmailFromSources(可无浏览器/无网络单测,锁定「购买绑定哪个邮箱」)。
// resolveEmail 一并导出以便在浏览器 mock 下做集成级断言;二者行为不变,仅新增可见性。
export const __test = { resolveEmailFromSources, resolveEmail };