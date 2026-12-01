// scripts/addSeo.mjs — 幂等 codemod：给「有 subtitle、尚未接 SeoHead」的页面补 SEO 元数据。
//
// 背景：全站 ~100 个计算器/工具页只有裸 <Head><title>{L.title}</title></Head>，缺
// name="description" + Open Graph → 这些页正是用户会去 Google 搜的产品页，SEO 缺口大。
// 但盲改 100 个 JSX 风险高。本脚本安全化：
//   · 只改「源码含 subtitle: 字段 且 尚未含 SeoHead」的页（能用 L.subtitle 生成合法描述才改）
//   · 保留原有 <Head>/<title>，仅在其后追加 <meta description> + <meta robots> + <SeoHead>
//   · 幂等：已含 SeoHead 的页跳过；默认 dry-run（只打印，不写盘），--apply 才写
//   · 跳过 _app/_document/api/404/500/en/动态路由 [...] 等非页面文件
//
// 用法：node scripts/addSeo.mjs            （dry-run）
//        node scripts/addSeo.mjs --apply    （写盘，建议随后 npm run build + npm test 验证）

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const PAGES_DIR = path.join(ROOT, "pages");
const APPLY = (process.argv || []).includes("--apply");

// 排除：非页面 / 动态路由 / 本地重定向
function isSkippable(file) {
  if (file.startsWith("_") || file === "404.js" || file === "500.js") return true;
  if (file.includes("[") || file.includes("]")) return true; // 动态路由
  if (file === "en.js" || file.endsWith(".js") === false) return true;
  return false;
}

const IMPORT_LINE = 'import SeoHead from "../components/SeoHead.js";\n';

// 这些是 auth/反馈/搜索/个性化/locale/错误页：即便有 L.title+subtitle，也【不可索引】。
// codemod 对它们写 noindex,nofollow（而非 index,follow），避免「登录/搜索结果/个人仪表盘/locale 别名/错误页被收录」的 SEO 缺陷。
const NOINDEX_PAGES = new Set(["login", "nps", "search", "watchlist", "paper", "dashboard", "en", "zh", "500"]);

function slugFrom(file) {
  return "/" + file.replace(/\.js$/, "");
}

function processFile(file) {
  const full = path.join(PAGES_DIR, file);
  let src = fs.readFileSync(full, "utf8");

  // 幂等：已接 SeoHead 跳过
  if (src.includes("SeoHead")) return { file, action: "skip:already" };
  // 必须有 subtitle 字段才改（否则描述无源，跳过）
  if (!/subtitle\s*:/.test(src)) return { file, action: "skip:no-subtitle" };
  // 关键安全闸：只有 <title> 真正引用 L.title 的页才改（确保 L 在渲染作用域内；
  // 排除 launchcheck/privacy/terms/putseller 这类用 view/meta/t 等其它源、无 L 对象的页）
  const firstTitle = src.match(/<title>[^<]*<\/title>/);
  if (!firstTitle || !/L\.title/.test(firstTitle[0])) return { file, action: "skip:title-not-L" };

  // 1. 在第一个 </title> 之后追加 3 行（保留原 <title>）
  const marker = "</title>";
  const idx = src.indexOf(marker);
  if (idx === -1) return { file, action: "skip:no-title" };
  const insertAt = idx + marker.length;
  const slug = slugFrom(file);
  const base = slug.replace(/^\//, "");
  const robots = NOINDEX_PAGES.has(base) ? "noindex, nofollow" : "index, follow";
  const block =
    '\n        <meta name="description" content={L.subtitle} />\n' +
    `        <meta name="robots" content="${robots}" />\n` +
    `        <SeoHead title={L.title} description={L.subtitle} path="${slug}" />\n`;
  let out = src.slice(0, insertAt) + block + src.slice(insertAt);

  // 2. 加 import（在 next/head 之后；无则加到首个 import 后）
  if (!out.includes(IMPORT_LINE.trim())) {
    const headImport = out.indexOf('import Head from "next/head";');
    if (headImport !== -1) {
      const after = out.indexOf("\n", headImport) + 1;
      out = out.slice(0, after) + IMPORT_LINE + out.slice(after);
    } else {
      const firstImport = out.indexOf("import ");
      const after = out.indexOf("\n", firstImport) + 1;
      out = out.slice(0, after) + IMPORT_LINE + out.slice(after);
    }
  }

  if (APPLY) fs.writeFileSync(full, out, "utf8");
  return { file, action: "fix", slug };
}

const files = fs
  .readdirSync(PAGES_DIR)
  .filter((f) => f.endsWith(".js") && !isSkippable(f))
  .sort();

const results = files.map(processFile);
const fixed = results.filter((r) => r.action === "fix");
const skipped = results.filter((r) => r.action !== "fix");

console.log(`\n[addSeo] 扫描 ${files.length} 页 | 待修 ${fixed.length} | 跳过 ${skipped.length}${APPLY ? " | MODE=APPLY(已写盘)" : " | MODE=dry-run(未写盘)"}`);
console.log(`\n-- 待修样例(前 15) --`);
for (const r of fixed.slice(0, 15)) console.log(`  ✓ ${r.file} → path=${r.slug}`);
if (fixed.length > 15) console.log(`  … 其余 ${fixed.length - 15} 页`);
console.log(`\n-- 跳过原因统计 --`);
const byReason = {};
for (const r of skipped) byReason[r.action] = (byReason[r.action] || 0) + 1;
for (const [k, v] of Object.entries(byReason)) console.log(`  ${k}: ${v}`);
console.log(`\n[addSeo] ${APPLY ? "已写盘。请运行 npm run build && npm test 验证。" : "dry-run。确认后：node scripts/addSeo.mjs --apply"}`);