/**
 * 电子书商店 — 购买 + 下载 + 访问控制
 *
 * 数据流：
 *   用户点击购买 → Stripe Checkout → Webhook → 记录购买到 Supabase
 *   用户点击下载 → 验证购买记录 → 生成 R2 签名 URL → 返回给浏览器
 *
 * 环境变量：
 *   SUPABASE_SERVICE_ROLE_KEY — Supabase 服务密钥（服务端）
 *   R2_ACCOUNT_ID, R2_API_TOKEN — R2 写入权限
 */

import { getSupabaseServiceClient } from "./supabase.js";
import { isSubscriptionActive } from "./stripe.js";

/**
 * 检查用户是否购买了某本书
 * @param {string} userEmail - 用户邮箱
 * @param {string} bookSlug - 书籍 slug
 * @returns {Promise<boolean>}
 */
export async function hasPurchased(userEmail, bookSlug) {
  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    // 降级：免费书直接放行
    return isFreeBook(bookSlug);
  }

  const { data, error } = await supabase
    .from("purchases")
    .select("*")
    .eq("email", userEmail)
    .eq("book_slug", bookSlug)
    .single();

  if (error) return false;
  return !!data;
}

/**
 * 记录一笔购买
 * @param {string} userEmail
 * @param {string} bookSlug
 * @param {string} stripePaymentId
 */
export async function recordPurchase(userEmail, bookSlug, stripePaymentId) {
  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    console.warn("Supabase not configured, purchase not recorded");
    return false;
  }

  const { error } = await supabase.from("purchases").insert({
    email: userEmail,
    book_slug: bookSlug,
    stripe_payment_id: stripePaymentId,
    created_at: new Date().toISOString(),
  });

  if (error) {
    console.error("Record purchase failed:", error.message);
    return false;
  }
  console.log(`✓ Purchase recorded: ${userEmail} → ${bookSlug}`);
  return true;
}

/**
 * 获取下载 URL
 * @param {string} userEmail
 * @param {string} bookSlug
 * @param {string} format - "pdf" | "epub" | "html"
 * @returns {Promise<string|null>} 签名 URL 或 null（未购买）
 */
// 安全：R2 对象 key 由客户端 slug + format 拼成，必须先白名单规范化，防路径穿越 /
// 对象枚举（如 slug="../secret"、format="../x"、slug="a%2Fb" 编码绕过）。
// slug 只允许小写 kebab-case；format 限定 {pdf,epub,html}。非法即返回 null（绝不签出 key）。
const ALLOWED_FORMATS = new Set(["pdf", "epub", "html"]);

/**
 * 构造受控的 R2 对象 key（纯函数，可单测）。
 * @returns {string|null} 规范化后的 key；slug/format 非法时返回 null。
 */
export function buildR2DownloadKey(slug, format = "pdf", lang = "en") {
  const s = typeof slug === "string" ? slug.trim() : "";
  if (!s || s.length > 128 || /[^a-z0-9_-]/.test(s)) return null; // 含 / .. % 控制字符等即拒
  const fmt = ALLOWED_FORMATS.has(String(format).toLowerCase()) ? String(format).toLowerCase() : "pdf";
  const langKey = lang === "cn" || lang === "zh" ? "cn" : "en";
  return langKey === "cn" ? `files/${s}.cn.${fmt}` : `files/${s}.${fmt}`;
}

/**
 * 下载权益判定（交付路径的唯一事实源）：
 *   {kind:"invalid"}  slug/format 非法（路径穿越等）→ 调用方 400
 *   {kind:"free", url} 免费书 → 302 到公开 URL
 *   {kind:"denied"}    未购买 → 403
 *   {kind:"paid", key} 已购 → 服务端流式交付私有桶对象（不再签 R2 URL：
 *                      client/v4 无 presign 端点，实测 404；见 PLAN 波二十六）
 */
export async function getDownloadEntitlement(userEmail, bookSlug, format = "pdf", lang = "en") {
  // 先规范化 key：非法 slug/format 直接拒绝，绝不进入交付
  const key = buildR2DownloadKey(bookSlug, format, lang);
  if (!key) return { kind: "invalid" };

  // 免费书直接放行（isFreeBook 是 async，必须 await，否则恒为真 → 跳过购买校验）
  if (await isFreeBook(bookSlug)) {
    const url = getFreeBookUrl(bookSlug, format, lang);
    return url ? { kind: "free", url } : { kind: "invalid" };
  }

  const purchased = await hasPurchased(userEmail, bookSlug);
  if (!purchased) return { kind: "denied" };
  return { kind: "paid", key };
}

/**
 * @deprecated 旧契约保留位（platformContract 测试锁导出存在性）。
 * 付费书已改服务端流式交付（见 getDownloadEntitlement），本入口只回答免费书 URL；
 * 付费/拒绝/非法一律返回 null。新代码请用 getDownloadEntitlement。
 */
export async function getDownloadUrl(userEmail, bookSlug, format = "pdf", lang = "en") {
  const ent = await getDownloadEntitlement(userEmail, bookSlug, format, lang);
  return ent.kind === "free" ? ent.url : null;
}

/**
 * 免费书判断
 */
export async function isFreeBook(bookSlug) {
  const demo = !process.env.R2_ACCOUNT_ID; // 本地/预览未配 R2 → 演示放行
  try {
    const { fetchEbookIndex } = await import("./r2.js");
    const books = await fetchEbookIndex();
    const book = books.find((b) => b.slug === bookSlug);
    // 安全：索引查无此书 → 不当免费（fail-closed，防对象枚举）；仅演示模式才放行
    if (!book) return demo;
    return book.price === 0;
  } catch {
    // 安全修复：R2 已配置（生产）但索引拉取失败时【fail-closed】，绝不把付费内容当免费放行。
    // 仅演示模式（未配 R2_ACCOUNT_ID）降级放行，保留本地/预览体验。
    return demo;
  }
}

/**
 * 免费书直接 URL
 */
function getFreeBookUrl(bookSlug, format, lang = "en") {
  const key = buildR2DownloadKey(bookSlug, format, lang);
  if (!key) return null; // 与 getDownloadUrl 同口径：非法 slug/format 不签出
  const R2_PUBLIC_URL =
    process.env.R2_PUBLIC_URL || "https://your-bucket.r2.cloudflarestorage.com";
  return `${R2_PUBLIC_URL}/${key}`;
}

/**
 * 获取用户已购书单
 */
export async function getUserPurchases(userEmail) {
  const supabase = getSupabaseServiceClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("purchases")
    .select("book_slug, created_at")
    .eq("email", userEmail);

  return error ? [] : data.map((r) => r.book_slug);
}

// ── 订阅访问控制（与 hasPurchased / getUserPurchases 对称；消费 isSubscriptionActive + subscriptions 表）──

/**
 * 取用户所有【有效】订阅（status ∈ active / trialing，其余一律排除）。
 * 无 Supabase / 出错 → []（安全降级：无有效订阅即无权）。
 * @param {string} userEmail
 * @returns {Promise<Array>}  有效订阅行（{plan,status,interval,...}）
 */
export async function getUserSubscriptions(userEmail) {
  const supabase = getSupabaseServiceClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("subscriptions")
    .select("plan, status, interval, current_period_end, cancel_at_period_end, stripe_customer_id")
    .eq("email", userEmail);

  if (error) return [];
  return (data || []).filter((r) => isSubscriptionActive(r.status));
}

/**
 * 用户是否有【有效】订阅。
 * @param {string} userEmail
 * @param {string} [plan]  指定方案 key（basic/putseller/proquant）；省略=任意有效订阅
 * @returns {Promise<boolean>}
 */
export async function hasActiveSubscription(userEmail, plan) {
  if (!userEmail) return false;
  const subs = await getUserSubscriptions(userEmail);
  if (!plan) return subs.length > 0;
  return subs.some((r) => r.plan === plan);
}

/**
 * ProQuant 门控原语（§8/§0g 缺口）：用户是否有【有效 ProQuant 订阅】。
 * 薄封装 hasActiveSubscription(email, "proquant")，作为「保护 ProQuant 付费功能」的单一事实源。
 *
 * 决策（保守默认，可调）：ProQuant 是 premium「量化」权益，任何 ProQuant 付费功能/页面在
 * 授权校验时应调用本原语；未配置/出错/无订阅一律 false（fail-closed，绝不越权）。
 * 接入方式见 pages/api/subscription-status.js（响应含 proquant 字段，供前端门控）。
 *
 * @param {string} userEmail
 * @returns {Promise<boolean>}
 */
export async function isProQuantEntitled(userEmail) {
  return hasActiveSubscription(userEmail, "proquant");
}