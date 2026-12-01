// tests/errorPages.i18n.test.mjs — 错误页双语完整性（防回归）
//
// Next.js 特殊页 404/500 容易被忘记国际化：en 模式下若硬编码中文，
// 海外用户会看到中文错误页。本测试从源层面确保每个错误页都走 i18n 系统
// （useLanguage + zh/en 双块 + JSX 用 {L.*}），而非硬编码中文。
// 背景：500.js 曾硬编码「服务器错误 / 请稍后重试 / 返回首页」，已改为镜像 404.js。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.join(__dirname, "..", "pages");

// Next.js 特殊错误页
const errorPages = ["404.js", "500.js"];

test("每个错误页都接入 i18n（useLanguage + zh/en 双块）", () => {
  for (const f of errorPages) {
    const src = fs.readFileSync(path.join(pagesDir, f), "utf8");
    assert.ok(
      /useLanguage/.test(src),
      `${f} 应使用 useLanguage 读取 UI 语言`
    );
    assert.ok(
      /const\s+zh\s*=\s*\{/.test(src),
      `${f} 应有 zh 语言块`
    );
    assert.ok(
      /const\s+en\s*=\s*\{/.test(src),
      `${f} 应有 en 语言块（en 模式不可缺失）`
    );
    assert.ok(
      /lang\s*===\s*"en"/.test(src),
      `${f} 应按 lang 选择语言块`
    );
  }
});

test("错误页 JSX 用 {L.*} 渲染文案（无硬编码中文标题）", () => {
  for (const f of errorPages) {
    const src = fs.readFileSync(path.join(pagesDir, f), "utf8");
    // 主标题应来自语言块 {L.title}，而非硬编码 <h1>中文</h1>
    assert.ok(
      /\{L\.title\}/.test(src),
      `${f} 主标题应使用 {L.title}`
    );
    // 不应出现硬编码中文 h1（旧 500.js 形式：<h1 ...>服务器错误</h1>）
    const m = src.match(/<h1[^>]*>([^<]+)<\/h1>/);
    assert.ok(
      !m || !/[\u3400-\u9fff]/.test(m[1]),
      `${f} <h1> 不应硬编码中文（旧形式已废弃）`
    );
  }
});

test("错误页带导航/页脚与跳转入口（用户可恢复）", () => {
  for (const f of errorPages) {
    const src = fs.readFileSync(path.join(pagesDir, f), "utf8");
    assert.ok(/import\s+Navbar/.test(src), `${f} 应引入 Navbar`);
    assert.ok(/import\s+Footer/.test(src), `${f} 应引入 Footer`);
    assert.ok(
      /href\s*=\s*['"]\/signals['"]/.test(src),
      `${f} 应提供 /signals 跳转入口`
    );
  }
});