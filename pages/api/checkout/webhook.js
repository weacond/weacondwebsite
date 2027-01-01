export const config = { runtime: "edge" };
import { toEdge } from "../../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// Stripe Webhook — 处理支付事件并记录到 Supabase
// 事件: checkout.session.completed
//
// 购买记录写入 purchases 表（按 email 去重，唯一索引 email+book_slug）
// 套装逻辑：is_bundle=true 时，写入 bundle-all + 全部 25 本书 slug

import { BOOK_CATALOG, buildSubscriptionRow } from "../../../lib/stripe.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";

const BUNDLE_SLUG = "bundle-all";

/**
 * Stripe Webhook 验签（Edge 兼容版，用 Web Crypto 的 HMAC-SHA256 实现）。
 * 等价于 Stripe Node SDK 的 webhooks.constructEvent，但无需 Node 运行时。
 * 参考官方算法：https://stripe.com/docs/webhooks/verify-signature
 */
async function verifyStripeWebhook(rawBody, signatureHeader, secret) {
  if (!signatureHeader) throw new Error("Missing stripe-signature header");

  const parts = {};
  // Stripe 用 ";" 分隔字段（t=...;v1=...），必须按 ";" 拆分（原实现误用 "," 会把
  // "t=123;v1=abcd" 解析成 k=t/v="123;v1"，丢弃 v1 哈希，导致所有合法 webhook 被拒、
  // 用户付款后购买记录永不写入）。用 indexOf 只按第一个 "=" 拆分，稳健兼容值含 "="。
  for (const pair of signatureHeader.split(";")) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (k) parts[k] = v;
  }
  const timestamp = parts["t"];
  const signatureHash = parts["v1"];
  if (!timestamp || !signatureHash) throw new Error("Malformed stripe-signature");

  // 防重放：拒绝时间戳超过 5 分钟的请求
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (Number.isNaN(timestamp) || ageSeconds > 300) {
    throw new Error("Timestamp outside tolerance window");
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${rawBody}`)
  );

  const hex = Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // 恒定时间比较，避免时序攻击
  if (hex.length !== signatureHash.length) throw new Error("Signature length mismatch");
  let mismatch = 0;
  for (let i = 0; i < hex.length; i++) {
    mismatch |= hex.charCodeAt(i) ^ signatureHash.charCodeAt(i);
  }
  if (mismatch !== 0) throw new Error("Signature verification failed");

  return JSON.parse(rawBody);
}
// recordEvent — 把已验签事件写入 Supabase（purchases / subscriptions）。
// supabase 可注入 mock（测试）；为 null 时跳过写入（仅记录日志）。
// 抽成纯函数（supabase 作入参），使 webhook 落库逻辑可无网络单测。
export async function recordEvent(event, supabase) {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      const email = session.customer_email;
      const meta = session.metadata || {};
      const slug = meta.slug || "unknown";
      const isBundle = String(meta.is_bundle) === "true";
      const amountCents = parseInt(meta.amount_cents || "0", 10);

      console.log(`✓ Purchase: ${slug} (bundle=${isBundle}) for ${email} — $${(amountCents / 100).toFixed(2)}`);

      if (supabase) {
        // 套装：解锁全部 25 本 + 记录 bundle-all
        const slugsToWrite = isBundle
          ? [BUNDLE_SLUG, ...BOOK_CATALOG.map((b) => b.slug)]
          : [slug];

        for (const s of slugsToWrite) {
          const { error } = await supabase
            .from("purchases")
            .upsert(
              {
                email,
                book_slug: s,
                stripe_payment_id: session.payment_intent || null,
                amount_cents: s === BUNDLE_SLUG ? amountCents : (isBundle ? 0 : amountCents),
                is_bundle: isBundle && s === BUNDLE_SLUG,
                created_at: new Date().toISOString(),
              },
              { onConflict: "email,book_slug" }
            );
          if (error) console.error(`Supabase purchase write failed for ${s}:`, error.message);
        }
        console.log(`✓ Wrote ${slugsToWrite.length} purchase rows for ${email}`);
      }

      // §8 分润闭环最后一条（§0r 注明的独立后续）：若该 checkout 是一次【策略】销售
      // （metadata.strategy_id 存在），幂等落 strategy_sales（同 stripe_payment_id 不重复计，
      // feed → buildSettlementRows → strategy_revenue_ledger 分润）。
      // provider-agnostic：仅读 metadata.strategy_id，无 catalog 依赖；非策略销售则 no-op，book 逻辑不变。
      const strategyId = meta.strategy_id;
      if (strategyId && supabase) {
        const rawSaleType = String(meta.sale_type || "one_time");
        const saleType = ["one_time", "subscription", "refund"].includes(rawSaleType)
          ? rawSaleType
          : "one_time";
        const { error } = await supabase
          .from("strategy_sales")
          .upsert(
            {
              strategy_id: strategyId,
              email,
              amount_cents: amountCents,
              sale_type: saleType,
              stripe_payment_id: session.payment_intent || session.id || null,
              created_at: new Date().toISOString(),
            },
            { onConflict: "stripe_payment_id" }
          );
        if (error) console.error(`Supabase strategy_sales write failed:`, error.message);
        else console.log(`✓ Strategy sale: ${strategyId} for ${email} — $${(amountCents / 100).toFixed(2)} (${saleType})`);
      }
      break;
    }

    // 订阅生命周期：created / updated（续费/改档/取消）/ deleted → upsert 一行订阅状态。
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const row = buildSubscriptionRow(event);
      if (!row) {
        console.log(`Skip subscription event ${event.type}: no attributable row`);
        break;
      }
      if (supabase) {
        const { error } = await supabase
          .from("subscriptions")
          .upsert(row, { onConflict: "stripe_subscription_id" });
        if (error) console.error(`Supabase subscription write failed:`, error.message);
        else console.log(`✓ Subscription ${row.status} for ${row.email} (${row.plan})`);
      }
      break;
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object;
      console.log(`⚠ Payment failed for customer: ${invoice.customer}`);
      // 生产环境可在此发提醒邮件
      break;
    }

    default:
      console.log(`Unhandled event type: ${event.type}`);
  }
}



async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
    return res.status(503).json({ error: "Stripe not configured" });
  }

  // Edge 运行时下 req.body 是原始请求体流，先取成字符串用于验签
  // （Stripe 要求对原始字节做 HMAC，不能是已解析的 JSON 对象）
  const rawBody = await req.text();
  const sig = req.headers["stripe-signature"];
  let event;

  try {
    event = await verifyStripeWebhook(rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error("Webhook signature error:", err.message);
    return res.status(400).json({ error: "Invalid signature" });
  }

  // 验签通过后再落库；落库逻辑抽成纯函数 recordEvent(event, supabase)（supabase 可注入 mock，便于单测）。
  await recordEvent(event, getSupabaseServiceClient());

  res.status(200).json({ received: true });
}