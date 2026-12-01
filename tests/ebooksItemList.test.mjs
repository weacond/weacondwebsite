// tests/ebooksItemList.test.mjs — 电子书市场页 ItemList 结构化数据集成（防回归）
//
// 背景：公共市场页 pages/ebooks.js 曾有完整 meta 但缺 JSON-LD 结构化数据（SEO 缺陷）。
// 已用通用 StructuredData + itemLd 注入 ItemList。本测试从源层面守住该集成：
// 页面必须 import 并渲染 itemLd，且把书目映射为 {titleEn, title, href}、href 指向 /ebooks/。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(
  path.join(__dirname, "..", "pages", "ebooks.js"),
  "utf8"
);

test("ebooks.js 复用通用 JSON-LD 注入（StructuredData + itemLd）", () => {
  assert.ok(
    /import\s+StructuredData\s+from\s+["']\.\.\/components\/StructuredData["']/.test(src),
    "应 import StructuredData 组件"
  );
  assert.ok(
    /import\s*\{[^}]*\bitemLd\b[^}]*\}\s*from\s+["']\.\.\/lib\/jsonLd["']/.test(src),
    "应 import itemLd"
  );
  assert.ok(
    /<StructuredData[\s\S]*?data=\{itemLd\(/.test(src),
    "应渲染 <StructuredData data={itemLd(...)} />"
  );
});

test("ItemList 每项映射书名与 href（指向 /ebooks/）", () => {
  // 必须把书目映射为 itemLd 可识别的 {titleEn, title, href}
  assert.ok(/titleEn:/.test(src), "应映射 titleEn（英文章名）");
  assert.ok(/title:/.test(src), "应映射 title（中文章名）");
  assert.ok(
    /href:\s*[`'"]\/ebooks\//.test(src),
    "href 应指向 /ebooks/ 详情路由"
  );
});

test("空目录不渲染空 ItemList（防脏数据）", () => {
  assert.ok(
    /safeBooks\.length\s*>\s*0\s*&&\s*[\s\S]*?StructuredData/.test(src),
    "应在 safeBooks.length > 0 时才渲染 StructuredData"
  );
});