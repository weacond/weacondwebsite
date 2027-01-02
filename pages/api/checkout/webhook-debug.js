export const config = { runtime: "edge" };
// 临时诊断端点 v2（2027-01-02 webhook 500 排障专用，定位后立即删除）：
// 在运行时执行与 webhook 同款的 purchases upsert（探针行，随即删除），回传真实错误；
// 附运行时 SUPABASE_SERVICE_ROLE_KEY / URL 的 sha256（哈希不泄密钥本体）与本地比对。
import { toEdge } from "../../../lib/edge-res.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";

async function handler(req, res) {
  const out = {};
  const sha = async (s) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  const svc = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  out.svcLen = svc.length;
  out.svcSha256 = await sha(svc);
  out.urlSha256 = await sha(url);
  const supabase = getSupabaseServiceClient();
  out.clientNull = supabase === null || supabase === undefined;
  if (supabase) {
    const email = "probe-runtime-upsert-20270102@example.com";
    const row = {
      email,
      book_slug: "the-nature-of-money",
      stripe_payment_id: "pi_probe_runtime",
      amount_cents: 1,
      is_bundle: false,
      created_at: new Date().toISOString(),
    };
    const r = await supabase.from("purchases").upsert(row, { onConflict: "email,book_slug" }).select();
    out.upsertError = r.error ? JSON.stringify(r.error) : null;
    out.upsertRows = Array.isArray(r.data) ? r.data.length : null;
    if (r.error || (r.data && r.data.length)) {
      const d = await supabase.from("purchases").delete().eq("email", email);
      out.cleanupError = d.error ? JSON.stringify(d.error) : null;
    }
  }
  return res.status(200).json(out);
}

export default toEdge(handler);