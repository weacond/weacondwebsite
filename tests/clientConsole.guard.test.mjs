// tests/clientConsole.guard.test.mjs — 守卫：客户端代码不得含 console.log 调试噪音
//
// 为什么有牙：console.log 会随 bundle 进浏览器——①生产噪音；②可能把业务数据（价格/用户输入）
//   泄进任何人可打开的浏览器控制台。全站审计：客户端代码（pages/ 非 api + components/）0 处；
//   7 处全部在 pages/api/checkout/webhook.js（服务端路由，console.* 是本项目既定的可观测惯例，
//   purchase/cron/push 等 api 路由同样使用）——服务端不在半径内。本守卫锁死客户端干净基线防回归。
//
// 半径：pages/**/*.js 排除 pages/api/**（服务端）+ components/**/*.js。
// 只抓 console.log：console.error/warn 可能是有意的错误上报/降级提示，不在本守卫半径。
// 边界（刻意简单）：注释/字符串里出现字面 "console.log(" 也会被抓——防调试残留的同时，
//   迫使注释改用别的写法（可接受；当前全仓客户端 0 处，无存量摩擦）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const CONSOLE_LOG = /console\.log\s*\(/g;

// 返回该源码中 console.log( 的出现（{line, text}）。
function consoleLogViolations(src) {
  const out = [];
  for (const m of src.matchAll(CONSOLE_LOG)) {
    const line = src.slice(0, m.index).split("\n").length;
    const text = src.split("\n")[line - 1].trim().slice(0, 100);
    out.push({ line, text });
  }
  return out;
}

// 客户端文件清单：pages/ 递归但排除 api/ 子树 + components/ 递归。
function clientFiles() {
  const out = [];
  const pagesDir = path.join(root, "pages");
  if (fs.existsSync(pagesDir)) {
    for (const f of fs.readdirSync(pagesDir, { recursive: true }).map(String)) {
      if (!/\.jsx?$/.test(f)) continue;
      if (f.split(path.sep).includes("api")) continue; // 服务端路由，不在半径
      out.push({ rel: `pages/${f}`, abs: path.join(pagesDir, f) });
    }
  }
  const compDir = path.join(root, "components");
  if (fs.existsSync(compDir)) {
    for (const f of fs.readdirSync(compDir, { recursive: true }).map(String)) {
      if (!/\.jsx?$/.test(f)) continue;
      out.push({ rel: `components/${f}`, abs: path.join(compDir, f) });
    }
  }
  return out;
}

test("§hygiene{clientConsole} 客户端代码（pages 非 api + components）无 console.log", () => {
  const all = [];
  for (const { rel, abs } of clientFiles()) {
    const src = fs.readFileSync(abs, "utf8");
    for (const v of consoleLogViolations(src)) all.push(`${rel}:${v.line}: ${v.text}`);
  }
  assert.deepEqual(
    all,
    [],
    "客户端代码存在 console.log（生产噪音/数据泄入浏览器控制台风险）：\n" + all.join("\n")
  );
});

// 守卫有效性（正向对照）
test("§hygiene{clientConsole} 守卫有效性：console.log 被抓出 + error/warn 不受约束 + api 路由豁免", () => {
  assert.ok(consoleLogViolations("console.log('debug')").length >= 1, "console.log 必须被抓出");
  assert.equal(consoleLogViolations("console.error('e'); console.warn('w');").length, 0, "error/warn 不应误报");
  assert.equal(consoleLogViolations("const re = /console\\.log/;").length, 0, "模式文本（无括号调用）不应误报");
  // api 路由豁免：clientFiles 清单不含 pages/api/**
  const apis = clientFiles().filter((x) => x.rel.startsWith("pages/api/") || x.rel.includes(`${path.sep}api${path.sep}`));
  assert.equal(apis.length, 0, "api 路由不应进入客户端清单");
  // 客户端清单非空（守卫确有扫描对象）
  assert.ok(clientFiles().length >= 50, `客户端清单过小（${clientFiles().length}），扫描逻辑可能失效`);
});