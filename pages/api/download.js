export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// GET /api/download?slug=xxx&format=pdf
// 验证用户购买记录，返回 R2 签名 URL 或重定向
// 需要 Cookie 中的 Supabase access token 或 query param email

import { resolveEmail } from "../../lib/resolveEmail.js";
import { getDownloadEntitlement } from "../../lib/ebookStore.js";
import { fetchPrivateBytes } from "../../lib/r2.js";

// 安全设计集中在 lib/resolveEmail.js：生产用 cookie token 验真实 email，绝不信任 query.email。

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
  const format = params.get("format") || "pdf";
  const lang = params.get("lang") || "en";
  if (!slug) {
    return res.status(400).json({ error: "Missing slug parameter" });
  }

  // 从 cookie 的 Supabase token 解析真实邮箱（见文件顶部 resolveEmail）
  const userEmail = await resolveEmail(req);

  if (!userEmail) {
    return res.status(401).json({
      error: "Unauthorized",
      message: "请先登录后再下载",
    });
  }

  try {
    const ent = await getDownloadEntitlement(userEmail, slug, format, lang);
    if (ent.kind === "invalid") {
      return res.status(400).json({ error: "Bad request", message: "Invalid slug or format" });
    }
    if (ent.kind === "denied") {
      return res.status(403).json({
        error: "Forbidden",
        message: "未购买此书或购买记录不存在",
      });
    }
    if (ent.kind === "free") {
      // 免费书：302 到公开 URL
      return res.redirect(302, ent.url);
    }
    // 付费书：服务端流式交付。
    // 旧实现 302 到 R2 签名 URL，但 client/v4 并无 presign 端点（实测 404），
    // 改为用 API token 流式拉私有桶对象后直接回给浏览器（见 PLAN 波二十六）。
    const bytes = await fetchPrivateBytes(ent.key);
    if (!bytes) {
      return res.status(502).json({
        error: "Download failed",
        message: "内容源暂时不可用，请稍后重试",
      });
    }
    const langKey = lang === "cn" || lang === "zh" ? "cn" : "en";
    const fmt = String(format).toLowerCase() === "pdf" ? "pdf" : String(format).toLowerCase();
    res.setHeader("Content-Type", fmt === "pdf" ? "application/pdf" : "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${slug}.${langKey}.${fmt}"`);
    res.setHeader("Cache-Control", "no-store");
    res.status(200);
    res.send(bytes);
  } catch (err) {
    console.error("Download error:", err);
    res.status(500).json({ error: "Download failed" });
  }
}