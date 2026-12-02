// tests/apiErrorLeak.test.mjs — API 路由错误信息泄漏守卫（§0s 防回归）
//
// 背景：§0s 安全加固要求 5xx(及部分 4xx)一律回通用文案，绝不把上游 err.message / err.stack
// (可能含 HTTP 401 / 凭证 / 内部异常细节)透给客户端；真实错误仅落服务端日志(console.error 可留)。
// 曾发现 marketdata.js(500) 与 backtest.js(400) 把 err.message 透给客户端，已修为通用文案。
// 本测试扫描全部 pages/api/**/*.js，断言无「.json() 响应体里 error 取自 err.message/err.stack/模板」的泄漏。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.join(__dirname, "..", "pages", "api");

// 递归收集 api 路由源文件
function collect(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, acc);
    else if (entry.name.endsWith(".js")) acc.push(full);
  }
  return acc;
}

// 泄漏判定：一行里同时含 .json( 响应 + error 取自 err 的动态值(排除 console.* 日志)。
// 命中：error: err.message / error: err.stack / error: `${err...}`
const files = collect(apiDir);

test("API 路由清单非空(确保守卫真的扫到了文件)", () => {
  assert.ok(files.length >= 20, `应至少扫到 20 个 API 路由, 实际 ${files.length}`);
});

for (const file of files) {
  const rel = path.relative(path.join(__dirname, ".."), file).split(path.sep).join("/");
  const src = fs.readFileSync(file, "utf8");
  const lines = src.split("\n");

  test(`无 err.message/err.stack 泄漏到客户端: ${rel}`, () => {
    const bad = [];
    lines.forEach((line, i) => {
      if (/\bconsole\./.test(line)) return; // 服务端日志可含 err.message，不算泄漏
      // 该行 .json(...) 的 error 是否直接取自 err(动态)
      if (/\.json\s*\(/.test(line) && /error:\s*(?:err\.(?:message|stack)|`[^`]*\$\{[^`]*\berr)/.test(line)) {
        bad.push(`  L${i + 1}: ${line.trim()}`);
      }
      // 跨行：status(4xx/5xx).json 的下一行 error 取 err
      if (/status\s*\(\s*(?:4|5)\d\d\)\s*\.json\s*\(/.test(line) && i + 1 < lines.length) {
        const next = lines[i + 1];
        if (/\bconsole\./.test(next)) return;
        if (/error:\s*(?:err\.(?:message|stack)|`[^`]*\$\{[^`]*\berr)/.test(next)) {
          bad.push(`  L${i + 2}: ${next.trim()}`);
        }
      }
    });
    assert.equal(bad.length, 0, `${rel} 疑似把 err 动态信息透给客户端:\n${bad.join("\n")}`);
  });
}