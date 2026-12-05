// tests/blankLinkRel.guard.test.mjs — 守卫：所有 target="_blank" 外链必须带 rel 含 "noopener"
//
// 为什么有牙：target="_blank" 打开的新标签页能经 window.opener 访问并操控原页（tab-nabbing），
//   且默认会向目标泄露 Referer。现代浏览器已对 _blank 默认加 noopener 缓解，但显式 rel="noopener
//   noreferrer" 仍是隐私/安全的最佳实践，且不受浏览器默认策略漂移影响。本项目仅 1 处 _blank
//   （watchlist.js，已正确带 rel="noopener noreferrer"），本守卫锁死该不变量防回归。
//
// 实现要点：target/_blank 与 rel 都是简单字符串属性（不含 => 之类的 >），故用「所在元素 ±8 行窗口内
//   是否出现 rel=…noopener…」的稳健启发式；无需花括号感知（区别于 buttonType.guard）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const BLANK = /target\s*=\s*(?:"_blank"|\'_blank\'|\{\s*"_blank"\s*\}|\{\s*\'_blank\'\s*\})/g;
const REL_NOOPENER = /rel\s*=\s*[^>]*noopener/i;

// 返回该源码中「带 target=_blank 但其元素窗口内找不到 rel…noopener」的违规（{line, text}）。
function blankLinkViolations(src) {
  const lines = src.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    BLANK.lastIndex = 0;
    if (!BLANK.test(lines[i])) continue;
    const from = Math.max(0, i - 8);
    const to = Math.min(lines.length - 1, i + 8);
    const window = lines.slice(from, to + 1).join("\n");
    if (!REL_NOOPENER.test(window)) out.push({ line: i + 1, text: lines[i].trim().slice(0, 100) });
  }
  return out;
}

test("§a11y{blankLinkRel} 全站 target=\"_blank\" 外链均带 rel=\"…noopener…\"", () => {
  const dirs = ["pages", "components"];
  const all = [];
  for (const dir of dirs) {
    const dirPath = path.join(root, dir);
    if (!fs.existsSync(dirPath)) continue;
    const files = fs
      .readdirSync(dirPath, { recursive: true })
      .map(String)
      .filter((f) => f.endsWith(".js") || f.endsWith(".jsx"));
    for (const f of files) {
      const src = fs.readFileSync(path.join(dirPath, f), "utf8");
      const v = blankLinkViolations(src);
      for (const x of v) all.push(`${dir}/${f}:${x.line}: ${x.text}`);
    }
  }
  assert.deepEqual(
    all,
    [],
    "存在 target=\"_blank\" 未带 rel=noopener（tab-nabbing/Referer 泄露风险）：\n" + all.join("\n")
  );
});

// 守卫有效性（正向对照）
test("§a11y{blankLinkRel} 守卫有效性：缺 rel 被抓出 + 带 noopener 不误报（含多行元素）", () => {
  assert.ok(blankLinkViolations('<a href="x" target="_blank">go</a>').length >= 1, "缺 rel 必须被抓出");
  assert.equal(blankLinkViolations('<a href="x" target="_blank" rel="noopener noreferrer">go</a>').length, 0, "rel=noopener 不应误报");
  // 多行元素：rel 在相邻行也应被识别
  assert.equal(
    blankLinkViolations(['<a', '  href="x"', '  target="_blank"', '  rel="noopener"', '>go</a>'].join("\n")).length,
    0,
    "多行元素内 rel=noopener 应被识别"
  );
  // 仅 rel 但缺 noopener（如只写 noreferrer 之外的任意 rel）应仍被抓出
  assert.ok(blankLinkViolations('<a href="x" target="_blank" rel="custom">go</a>').length >= 1, "rel 不含 noopener 必须被抓出");
});
