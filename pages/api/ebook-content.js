export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// GET /api/ebook-content?slug=xxx
// 返回电子书【完整正文】。安全设计（不会泄漏）：
//   - 全文永远只从【私有桶】读取（R2_API_TOKEN + 私有桶名），公开桶里只有第1章预览。
//   - 付费书：必须先在 Supabase purchases 里有记录（按 email 或 auth token 查）才返回全文。
//   - 免费书（price_cents===0，若存在）：跳过购买校验，但仍从私有桶读全文。
// 绝不在任何分支从公开桶(R2_PUBLIC_URL)读取 content/* 全文。
//
// 用法：浏览器 fetch("/api/ebook-content?slug=xxx", { credentials: "include" })

import { getBook, hasAccess, getR2Key } from "../../lib/stripe.js";
import { fetchPrivateContent } from "../../lib/r2.js";
import { getSupabaseServiceClient } from "../../lib/supabase.js";
import { resolveEmail } from "../../lib/resolveEmail.js";

// 安全设计集中在 lib/resolveEmail.js：生产用 cookie token 验真实 email，绝不信任 query.email。
// （getSupabaseServiceClient 仍被下方 handler 直接使用，故保留其 import。）

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // 用 Web 标准 URL 解析 query（edge + node 双兼容；不依赖 req.query 是否被填充）。
  // 2027-01-02 事故：edge 下 req.query 可为 undefined，try 外解构直接抛未捕获 TypeError → 明文 500。
  // 约定同 pages/api/marketdata.js（searchParams）；测试 mock 只带 query → 回退之
  // （双兼容先例：lib/edge-res.js readJsonBody）。
  const params =
    typeof req.url === "string" && req.url
      ? new URL(req.url, "http://localhost").searchParams
      : new URLSearchParams(req.query || {});
  const slug = params.get("slug");
  const lang = params.get("lang");
  if (!slug) {
    return res.status(400).json({ error: "Missing slug" });
  }

  try {
    // 1. 从内存目录找这本书（含套装）
    const book = getBook(slug);
    if (!book) {
      return res.status(404).json({ error: "Book not found" });
    }

    // 2. 付费书：校验购买记录（免费书跳过）
    const isFree = book.price_cents === 0 || !book.price_cents;
    const supabase = getSupabaseServiceClient();

    if (!isFree && supabase) {
      const email = await resolveEmail(req);
      if (!email) {
        return res.status(401).json({ error: "请先登录", slug });
      }
      // 拉该用户名下所有已购 slug，交给 hasAccess 处理套装逻辑
      const { data } = await supabase
        .from("purchases")
        .select("book_slug")
        .eq("email", email);
      const owned = (data || []).map((r) => r.book_slug);
      if (!hasAccess(owned, slug)) {
        return res.status(403).json({
          error: "未购买",
          message: "需要购买此电子书才能查看完整内容",
          slug,
          price: book.price_cents,
        });
      }
    }

    // 3. 全文只从【私有】读取。英文=默认(content/{slug}.md)；中文=content/{slug}.cn.md（缺失回退英文）
    const keyEn = getR2Key(slug, "en"); // 默认英文
    const keyZh = getR2Key(slug, "zh"); // 中文 .cn.md
    const wantZh = lang === "zh" || lang === "cn";
    try {
      let content;
      if (wantZh && keyZh && keyZh !== keyEn) {
        try {
          content = await fetchPrivateContent(keyZh);
        } catch (zhErr) {
          content = await fetchPrivateContent(keyEn); // 中文缺失 → 回退英文
        }
      } else {
        content = await fetchPrivateContent(keyEn);
      }
      return res.status(200).json({
        slug,
        content,
        lang: wantZh ? "zh" : "en",
        isPreview: false,
        isFree,
      });
    } catch (err) {
      // 没有 R2 凭证（本地未配）时给个开发占位，避免整站崩
      console.error("private content fetch failed:", err.message);
      if (!process.env.R2_API_TOKEN) {
        return res.status(200).json({
          slug,
          content: `# ${book.title_en || slug}\n\n(开发占位：尚未配置 R2 私有桶)` ,
          isPreview: false,
          devMode: true,
        });
      }
      return res.status(502).json({ error: "Content fetch failed" });
    }
  } catch (err) {
    console.error("ebook-content error:", err);
    return res.status(500).json({ error: "Internal error" });
  }
}