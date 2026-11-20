#!/usr/bin/env node
// scripts/checkLeak.mjs 的纯判定单测（node:test）
// checkLeak 是 npm run build 的 prebuild 钩子，安全关键：阻止付费书全文/二进制进 public/。
// 已把其扫描+exit 包进 main() 并守卫为 isMain，故可安全 import 其纯判定。
// 重点：占位/越界/路径穿越必须被拒（放行=全文泄漏=退款+品牌损失）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isBinaryName,
  isAllowedEbooksFile,
  BINARY,
  MAX_PREVIEW_BYTES,
} from "../../scripts/checkLeak.mjs";

// —— isBinaryName：规则 1 ——
test("isBinaryName：pdf/epub/mobi → true（大小写不敏感）", () => {
  assert.equal(isBinaryName("book.pdf"), true);
  assert.equal(isBinaryName("book.epub"), true);
  assert.equal(isBinaryName("book.mobi"), true);
  assert.equal(isBinaryName("BOOK.PDF"), true); // 大小写不敏感
});
test("isBinaryName：文本/普通文件 → false（不误伤）", () => {
  assert.equal(isBinaryName("preview.md"), false);
  assert.equal(isBinaryName("index.json"), false);
  assert.equal(isBinaryName("readme.txt"), false);
  assert.equal(isBinaryName("notepdf"), false); // 扩展名不精确，不应命中
});
test("BINARY 正则可独立使用", () => {
  assert.ok(BINARY.test("x.mobi"));
  assert.ok(!BINARY.test("x.md"));
});

// —— isAllowedEbooksFile：规则 2（public/ebooks/ 只允许 index.json 与 preview/*.md）——
test("isAllowedEbooksFile：合法项放行", () => {
  assert.equal(isAllowedEbooksFile("index.json"), true);
  assert.equal(isAllowedEbooksFile("preview/the-nature-of-money.md"), true);
  assert.equal(isAllowedEbooksFile("preview/a-b-c.md"), true);
});
test("isAllowedEbooksFile：越界文件 → 拒绝（疑似全文泄漏）", () => {
  assert.equal(isAllowedEbooksFile("full-text.txt"), false);
  assert.equal(isAllowedEbooksFile("secret.pdf"), false);
  assert.equal(isAllowedEbooksFile("content/book.md"), false);
  assert.equal(isAllowedEbooksFile("INDEX.json"), false); // 大小写敏感，仅精确 index.json
});
test("isAllowedEbooksFile：路径穿越/嵌套 → 拒绝（[^/]+ 不含 /，关键安全边界）", () => {
  assert.equal(isAllowedEbooksFile("preview/../secret.md"), false);
  assert.equal(isAllowedEbooksFile("preview/sub/book.md"), false);
  assert.equal(isAllowedEbooksFile("../ebooks/full.md"), false);
  assert.equal(isAllowedEbooksFile("preview/"), false); // 仅目录，无 .md
});
test("isAllowedEbooksFile：空白/边界 → 拒绝", () => {
  assert.equal(isAllowedEbooksFile(""), false);
  assert.equal(isAllowedEbooksFile("index.json "), false); // 尾部空格
  assert.equal(isAllowedEbooksFile("index.jsonx"), false);
});

// —— 预览上限常量 ——
test("MAX_PREVIEW_BYTES = 30KB", () => {
  assert.equal(MAX_PREVIEW_BYTES, 30 * 1024);
});