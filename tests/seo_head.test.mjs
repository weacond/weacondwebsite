// tests/seo_head.test.mjs
// P0 防回归：Pages Router 页禁止「只有 export const metadata 而没有 next/head」。
//
// 背景：本仓用 Next.js Pages Router，但 `export const metadata` 是 App Router API，
// 在 Pages Router 中**被完全忽略**——不生成 <title>/<meta>/OG。若一页只有该导出
// 而没有 <Head>，则线上缺失 title/meta（SEO 缺陷）。曾出现于 pages/index.js、pages/ebooks.js。
//
// 断言：任何含 `export const metadata` 的 pages/**/*.js 必须同时引入 next/head
// （用了 <Head> 就必然 import next/head）。这样既不放行 index/ebooks 的旧缺陷，
// 也不会误伤「metadata + next/head」并存的页面。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PAGES_DIR = join(ROOT, "pages");

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else if (name.endsWith(".js") || name.endsWith(".jsx")) acc.push(p);
  }
  return acc;
}

test("Pages Router 页不得仅靠 export const metadata（须同时有 next/head）", () => {
  const offenders = [];
  for (const file of walk(PAGES_DIR)) {
    const src = readFileSync(file, "utf8");
    const hasMetadataExport = /export\s+const\s+metadata\s*=/.test(src);
    const usesHead = /from\s+["']next\/head["']/.test(src);
    if (hasMetadataExport && !usesHead) offenders.push(file.replace(ROOT + "/", ""));
  }
  assert.equal(
    offenders.length,
    0,
    "以下页面只有 App Router 的 `export const metadata`、没有 next/head，title/meta 不会渲染（SEO 缺陷）：\n" +
      offenders.join("\n"),
  );
});
