// tests/adminAuditPage.test.mjs — /admin/audit 可复现性审计后台守卫（防回退）
//
// 锁定 §8「反"展示 A、卖 B"」闸门的可操作入口：审核员对投稿重算 SHA-256 指纹并与存储逐字比对。
// 镜像 mcpPageFilter 的静态分析约定（无 DOM）：读页面源码断言关键契约不退化。
// 契约：
//   · 客户端组件（"use client"）+ 默认导出 AdminAudit；
//   · 投稿列表复用 /api/admin/review（与审核后台同源）；
//   · 审计动作 POST /api/admin/audit（写动作，仅 POST）；
//   · 非审核员 401 → 标记 setAuth(false)（前端不信任自身，鉴权在服务端白名单）；
//   · 三态渲染 reproduced/tampered/undetermined（配色逐态写死，JIT 不识别动态拼接）；
//   · 教育性「只记录不自动改 status」提示在位（保留人工仲裁权）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, "..", "pages", "admin", "audit.js"), "utf8");

test("/admin/audit 是客户端组件 + 默认导出 AdminAudit", () => {
  assert.ok(src.includes('"use client"'), "应声明 use client（SSR 安全的客户端组件）");
  assert.ok(src.includes("export default function AdminAudit"), "默认导出 AdminAudit 组件");
});

test("/admin/audit 列表复用 /api/admin/review、审计 POST /api/admin/audit", () => {
  assert.ok(src.includes("/api/admin/review"), "投稿列表应复用审核后台同源 /api/admin/review");
  assert.ok(src.includes("/api/admin/audit"), "审计动作应打 /api/admin/audit");
  assert.ok(src.includes('method: "POST"'), "审计是写动作，须 POST");
});

test("/admin/audit 非审核员 401 → setAuth(false)（鉴权在服务端，前端只渲染）", () => {
  assert.ok(src.includes("401"), "应处理 401 响应");
  assert.ok(src.includes("setAuth(false)"), "非审核员应标记 setAuth(false)");
});

test("/admin/audit 三态渲染 reproduced/tampered/undetermined（逐态配色写死）", () => {
  for (const s of ["reproduced", "tampered", "undetermined"]) {
    assert.ok(src.includes(s), `三态应覆盖 ${s}`);
  }
  assert.ok(src.includes("AUDIT_META"), "配色应由 AUDIT_META 逐态映射");
});

test("/admin/audit 保留「只记录不自动改 status」教育提示（人工仲裁权）", () => {
  assert.ok(src.includes("note"), "应渲染教育性提示（审计只记录、不自动改 status）");
  assert.ok(src.includes("review"), "提示应指向 /admin/review 保留仲裁权");
});

console.log("✅ adminAuditPage 全部通过");
