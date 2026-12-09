/**
 * Cloudflare R2 — 双桶架构
 *
 * 公开桶 weacond-public: 预览、封面、index.json（任何人可访问）
 * 私有桶 weacond-private: 完整内容、PDF/EPUB（需签名 URL）
 *
 * 环境变量：
 *   R2_PUBLIC_URL       — 公开桶 URL（构建时注入）
 *   R2_ACCOUNT_ID       — Cloudflare 账号 ID（运行时）
 *   R2_API_TOKEN        — R2 API Token（运行时，仅服务端）
 *   R2_PRIVATE_BUCKET   — 私有桶名（默认 weacond-private）
 */

const R2_PUBLIC_URL = process.env.R2_PUBLIC_URL || "https://weacond-public.r2.cloudflarestorage.com";
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_API_TOKEN = process.env.R2_API_TOKEN;
const R2_PRIVATE_BUCKET = process.env.R2_PRIVATE_BUCKET || "weacond-private";

/* ========== 公开读取 ========== */

// 归一化字段：统一 price（美元，来自 price_cents）、desc_cn/number，
// 让所有消费方（ebooks.js / [slug].js / ebookStore.js）用 .price 即可。
// 注意：本文件会被 Edge 路由（如 api/download）间接引用，故禁止在此使用 Node fs/path。
export function normalizeBook(b, i) {
  return {
    ...b,
    price: b.price_cents != null ? b.price_cents / 100 : Number(b.price || 0),
    desc_cn: b.desc_cn || b.desc || b.title_cn || "",
    desc: b.desc || b.desc_cn || b.title_en || "",
    number: b.number != null ? b.number : i + 1,
  };
}

/**
 * 解析"内容/预览路径"字段，支持两种写法（向后兼容）：
 *   - 字符串（单语言，默认视为中文）：lang="en" 时按约定在扩展名前插入 .en
 *     （preview/x.md → preview/x.en.md），由调用方在取不到该文件时回退到原字符串。
 *   - 对象 {zh, en, ...}（多语言）：优先 field[lang]，再 field.zh，再任一值。
 * 纯字符串运算，Edge 安全（不碰 fs）。
 */
// 约定：英文=默认(base .md，无后缀)；中文加 .cn（与 index.json 的 title_cn/desc_cn 命名一致）。
// 例：content/xxx.md=英文默认，content/xxx.cn.md=中文。字符串/对象两种 content 字段都能处理。
export function resolvePath(field, lang = "en") {
  const cn = lang === "cn" || lang === "zh";
  if (!field) return "";
  if (typeof field === "string") {
    if (!cn) return field;                       // 英文默认，原样返回
    if (/\.cn\.md$/i.test(field)) return field;  // 已是中文 .cn.md，不动
    const dot = field.lastIndexOf(".");
    return dot === -1 ? field + ".cn" : field.slice(0, dot) + ".cn" + field.slice(dot);
  }
  if (typeof field === "object") {
    return (cn ? field.cn : field.en) || field.en || Object.values(field)[0] || "";
  }
  return "";
}

/**
 * 从 R2 公开桶拉取 index.json（纯网络请求，Edge 安全）。
 * 若 R2 不可用则返回空数组——由页面 getStaticProps 用本地 public/ebooks/index.json 兜底。
 */
// R2 不可达时每个调用点都会失败（静态生成期每页 bundle 各失败一次，且 Next 按页
// 独立打包——模块级去重标志跨 bundle 不共享，实测只能 27→16）。降级契约本就是
// 「返回 []，由调用方用本地 index.json 兜底」，且调用方（pages/ebooks.js）已有
// 单条 fallback 日志——故此处完全静默，不再制造构建噪声。行为零改动。
export async function fetchEbookIndex() {
  try {
    const res = await fetch(`${R2_PUBLIC_URL}/index.json`, {
      headers: { "Cache-Control": "no-cache" },
    });
    if (res.ok) {
      const raw = await res.json();
      if (Array.isArray(raw)) return raw.map(normalizeBook);
    }
  } catch {
    // 静默降级：调用方负责兜底与（可选）日志
  }
  return [];
}

/** 公开资源 URL（封面、预览等） */
export function publicUrl(key) {
  return `${R2_PUBLIC_URL}/${key}`;
}

/** 拉取单本电子书预览（公开桶），按语言取（英文=默认；中文缺失由调用方回退英文） */
export async function fetchEbookContent(slug, lang = "en") {
  try {
    const index = await fetchEbookIndex();
    const book = index.find((b) => b.slug === slug);
    if (!book || !book.preview) return null;
    const key = resolvePath(book.preview, lang) || book.preview;
    const res = await fetch(publicUrl(key), {
      headers: { "Cache-Control": "no-cache" },
    });
    if (!res.ok) return null;
    return markdownToBlocks(await res.text());
  } catch (err) {
    console.error("R2 preview fetch error:", err.message);
    return null;
  }
}

/* ========== 私有读取（需 R2 API Token） ========== */

/** 生成私有文件的签名 URL（默认 1 小时有效） */
export async function generateSignedUrl(key, expirySeconds = 3600) {
  if (!R2_ACCOUNT_ID || !R2_API_TOKEN) {
    console.warn("R2 credentials missing, returning public URL fallback");
    return `${R2_PUBLIC_URL}/${key}`;
  }
  const url = `https://api.cloudflare.com/client/v4/accounts/${R2_ACCOUNT_ID}/r2/buckets/${R2_PRIVATE_BUCKET}/objects/${encodeURIComponent(key)}/presign`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${R2_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ expiry: expirySeconds, method: "GET" }),
    });
    if (!res.ok) { console.warn(`R2 presign ${res.status}`); return null; }
    const data = await res.json();
    return data.result?.url || null;
  } catch (err) {
    console.error("R2 presign error:", err.message);
    return null;
  }
}

/** 从私有桶读取完整内容（服务端，付费验证后调用） */
export async function fetchPrivateContent(key) {
  if (!R2_ACCOUNT_ID || !R2_API_TOKEN) {
    throw new Error("R2 credentials not configured");
  }
  const url = `https://api.cloudflare.com/client/v4/accounts/${R2_ACCOUNT_ID}/r2/buckets/${R2_PRIVATE_BUCKET}/objects/${encodeURIComponent(key)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${R2_API_TOKEN}` },
  });
  if (!res.ok) {
    throw new Error(`R2 fetch ${key} failed: ${res.status}`);
  }
  return await res.text();
}

/* ========== 写入（服务端） ========== */

/** 上传到私有桶 */
export async function uploadPrivate(key, body, contentType = "application/octet-stream") {
  if (!R2_ACCOUNT_ID || !R2_API_TOKEN) return false;
  const url = `https://api.cloudflare.com/client/v4/accounts/${R2_ACCOUNT_ID}/r2/buckets/${R2_PRIVATE_BUCKET}/objects/${encodeURIComponent(key)}`;
  try {
    const res = await fetch(url, {
      method: "PUT",
      headers: { Authorization: `Bearer ${R2_API_TOKEN}`, "Content-Type": contentType },
      body,
    });
    if (!res.ok) { console.error(`R2 upload ${res.status}`); return false; }
    console.log(`✓ R2 upload: ${key}`);
    return true;
  } catch (err) {
    console.error("R2 upload error:", err.message);
    return false;
  }
}

/* ========== Markdown 解析 ========== */

export function markdownToBlocks(md) {
  const lines = md.split("\n");
  const blocks = [];
  let inCode = false;
  let codeBuffer = [];
  let paragraphBuffer = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length) {
      blocks.push({ type: "paragraph", text: paragraphBuffer.join(" ").trim() });
      paragraphBuffer = [];
    }
  };

  for (const line of lines) {
    if (line.startsWith("```")) {
      if (inCode) {
        blocks.push({ type: "code", text: codeBuffer.join("\n") });
        codeBuffer = []; inCode = false;
      } else { flushParagraph(); inCode = true; }
      continue;
    }
    if (inCode) { codeBuffer.push(line); continue; }
    if (line.startsWith("### ")) { flushParagraph(); blocks.push({ type: "h3", text: line.slice(4) }); }
    else if (line.startsWith("## ")) { flushParagraph(); blocks.push({ type: "h2", text: line.slice(3) }); }
    else if (line.startsWith("# ")) { flushParagraph(); blocks.push({ type: "h1", text: line.slice(2) }); }
    else if (line.startsWith("> ")) { flushParagraph(); blocks.push({ type: "quote", text: line.slice(2) }); }
    else if (line.startsWith("- ") || line.startsWith("* ")) { flushParagraph(); blocks.push({ type: "list_item", text: line.slice(2) }); }
    else if (line.trim() === "") { flushParagraph(); }
    else { paragraphBuffer.push(line.trim()); }
  }
  if (inCode) { blocks.push({ type: "code", text: codeBuffer.join("\n") }); }
  flushParagraph();
  return blocks;
}