#!/usr/bin/env node
// lib/ebookStore.js 单测（node:test）— 锁安全关键纯函数 buildR2DownloadKey。
// 该函数是 R2 对象 key 的唯一构造口，防路径穿越 / 对象枚举 / 编码绕过（见源码注释）。
// 异步/网络相关（hasPurchased/getDownloadUrl 等）依赖 Supabase+R2，不在此测；本测锁纯安全门。
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildR2DownloadKey } from "../lib/ebookStore.js";

// —— 合法基础：slug 小写 kebab-case → files/<slug>.<fmt>[.cn] ——
test("buildR2DownloadKey：合法 slug → files/<slug>.pdf（默认 pdf / en）", () => {
  assert.equal(buildR2DownloadKey("my-book"), "files/my-book.pdf");
  assert.equal(buildR2DownloadKey("my_book", "pdf"), "files/my_book.pdf"); // 下划线合法
  assert.equal(buildR2DownloadKey("book-123"), "files/book-123.pdf");
});
test("buildR2DownloadKey：format 白名单 {pdf,epub,html}，大小写不敏感，非法回退 pdf", () => {
  assert.equal(buildR2DownloadKey("my-book", "epub"), "files/my-book.epub");
  assert.equal(buildR2DownloadKey("my-book", "html"), "files/my-book.html");
  assert.equal(buildR2DownloadKey("my-book", "PDF"), "files/my-book.pdf"); // 大小写
  assert.equal(buildR2DownloadKey("my-book", "Epub"), "files/my-book.epub");
  assert.equal(buildR2DownloadKey("my-book", "exe"), "files/my-book.pdf"); // 非法 → pdf
  assert.equal(buildR2DownloadKey("my-book", undefined), "files/my-book.pdf"); // 缺省
  assert.equal(buildR2DownloadKey("my-book", 123), "files/my-book.pdf"); // 非字符串 → pdf
  assert.equal(buildR2DownloadKey("my-book", "../"), "files/my-book.pdf"); // format 走白名单，穿越无效
});
test("buildR2DownloadKey：lang cn/zh → .cn.，其余/缺省 → en（无 .cn）", () => {
  assert.equal(buildR2DownloadKey("my-book", "pdf", "cn"), "files/my-book.cn.pdf");
  assert.equal(buildR2DownloadKey("my-book", "epub", "zh"), "files/my-book.cn.epub");
  assert.equal(buildR2DownloadKey("my-book", "pdf", "en"), "files/my-book.pdf");
  assert.equal(buildR2DownloadKey("my-book", "pdf", "fr"), "files/my-book.pdf"); // 非法 lang → en
  assert.equal(buildR2DownloadKey("my-book", "pdf", undefined), "files/my-book.pdf"); // 缺省 en
});
test("buildR2DownloadKey：slug 两端空白被 trim", () => {
  assert.equal(buildR2DownloadKey("  my-book  ", "pdf"), "files/my-book.pdf");
});

// —— 安全核心：路径穿越 / 对象枚举 / 编码绕过 → null（绝不签出 key）——
test("buildR2DownloadKey：路径穿越/枚举/编码 → null（fail-closed）", () => {
  assert.equal(buildR2DownloadKey("../secret", "pdf"), null); // 父级穿越
  assert.equal(buildR2DownloadKey("../../etc/passwd", "pdf"), null); // 多级穿越
  assert.equal(buildR2DownloadKey("a/b", "pdf"), null); // 子路径
  assert.equal(buildR2DownloadKey("a%2Fb", "pdf"), null); // 编码绕过 /
  assert.equal(buildR2DownloadKey("a%2E%2E", "pdf"), null); // 编码 ..
  assert.equal(buildR2DownloadKey("my book", "pdf"), null); // 空格
  assert.equal(buildR2DownloadKey("my\nbook", "pdf"), null); // 控制字符
  assert.equal(buildR2DownloadKey("My-Book", "pdf"), null); // 大写（要求小写 kebab-case）
  assert.equal(buildR2DownloadKey("book;rm", "pdf"), null); // 分号等非法字符
});
test("buildR2DownloadKey：slug 长度边界（>128 → null，=128 放行）", () => {
  assert.equal(buildR2DownloadKey("a".repeat(128), "pdf"), `files/${"a".repeat(128)}.pdf`);
  assert.equal(buildR2DownloadKey("a".repeat(129), "pdf"), null);
});
test("buildR2DownloadKey：slug 非字符串/空 → null（绝不签出）", () => {
  assert.equal(buildR2DownloadKey(null), null);
  assert.equal(buildR2DownloadKey(undefined), null);
  assert.equal(buildR2DownloadKey(123), null);
  assert.equal(buildR2DownloadKey(""), null);
  assert.equal(buildR2DownloadKey("   "), null); // 纯空白 trim 后空
});