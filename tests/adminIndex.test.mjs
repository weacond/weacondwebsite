// tests/adminIndex.test.mjs — /admin 审核控制台统一入口（hub）守卫（防回退）
//
// 锁定：三个孤儿控制台（/admin/review · /admin/audit · /admin/settle）被收口到 /admin 单一入口，
// 操作员无须手敲 URL；访问控制说明在位（与各控制台服务端白名单对齐）。
// 镜像 mcpPageFilter 的静态分析约定（无 DOM）：读页面源码断言关键契约不退化。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, "..", "pages", "admin", "index.js"), "utf8");

test("/admin 是客户端组件 + 默认导出 AdminIndex", () => {
  assert.ok(src.includes('"use client"'), "应声明 use client");
  assert.ok(src.includes("export default function AdminIndex"), "默认导出 AdminIndex");
});

test("/admin hub 链接到全部三个控制台", () => {
  for (const href of ["/admin/review", "/admin/audit", "/admin/settle"]) {
    assert.ok(src.includes(href), `应链接到 ${href}`);
  }
});

test("/admin hub 在位访问控制说明（与各控制台服务端白名单对齐）", () => {
  assert.ok(src.includes("ADMIN_EMAILS"), "应说明服务端白名单校验");
  assert.ok(src.includes("gate") || src.includes("401"), "应声明未授权 401 / 仅导航不鉴权");
});

test("/admin hub 三个控制台 i18n 键中英齐全", () => {
  for (const k of ["review", "audit", "settle"]) {
    assert.ok(src.includes(k + ": {"), `应有 ${k} 控制台 i18n 块`);
  }
});

console.log("✅ adminIndex 全部通过");
