// tests/publicCanonical.guard.test.mjs — 守卫：公开内容页（含 <h1>）必须声明索引意图
//
// 为什么有牙：每个公开页至少需要一条「索引意图」通道——SeoHead（渲染 canonical + OG）、字面
// rel="canonical"、或 robots meta。三者全缺时搜索引擎没有 canonical 信号（重复内容风险）、
// 社交分享面无元数据口径。曾有 strategies/[id] 与 signals/[ticker]（SSG 可索引落地页）只有
// <title>、admin×5 三者全缺（§0{oo} 修复）；本守卫锁死「每页声明意图」的不变量。
// 半径=pages/（排除 api/ 子树与 _app/_document；无 <h1> 的页不在半径——嵌入/过渡页无索引面）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 源码层检查（抗格式漂移）：有 <h1> 但 SeoHead / rel=canonical / robots 三通道全缺 → 违规
function canonViolations(src) {
  if (!/<h1(?:[\s>]|$)/.test(src)) return [];
  const hasChannel =
    /<SeoHead[\s>]/.test(src) ||
    /rel=["']canonical["']/.test(src) ||
    /name=["']robots["']/.test(src);
  return hasChannel ? [] : ["缺 SeoHead / rel=canonical / robots——未声明索引意图"];
}

function pageFiles() {
  const dirPath = path.join(root, "pages");
  return fs
    .readdirSync(dirPath, { recursive: true })
    .map(String)
    .filter(
      (f) =>
        (f.endsWith(".js") || f.endsWith(".jsx")) &&
        !f.startsWith("api" + path.sep) &&
        !f.includes(path.sep + "api" + path.sep) &&
        f !== "_app.js" &&
        f !== "_document.js"
    );
}

test("§seo{publicCanonical} 公开页（含 h1）必须声明索引意图（SeoHead/canonical/robots 任一）", () => {
  const bad = [];
  for (const f of pageFiles()) {
    const src = fs.readFileSync(path.join(root, "pages", f), "utf8");
    for (const v of canonViolations(src)) bad.push(`pages/${f}: ${v}`);
  }
  assert.deepEqual(
    bad,
    [],
    "以下公开页未声明索引意图（无 canonical 信号，重复内容/分享面风险）：\n" + bad.join("\n")
  );
});

test("§seo{publicCanonical} 守卫有效性：违规被抓 + 三通道各自不误报", () => {
  // 坏：只有 h1 + title（§0{oo} 修复前 strategies/[id] 形态）
  assert.ok(canonViolations("<h1>x</h1><title>t</title>").length >= 1, "三通道全缺必须被抓出");
  // 好：字面 canonical（index.js/ebooks.js 手写范式）
  assert.equal(canonViolations('<h1>x</h1><link rel="canonical" href="https://e.com/" />').length, 0, "手写 canonical 不应误报");
  // 好：robots（admin noindex / 公开 index,follow 都算声明意图）
  assert.equal(canonViolations('<h1>x</h1><meta name="robots" content="noindex, nofollow" />').length, 0, "robots 不应误报");
  // 好：SeoHead
  assert.equal(canonViolations('<h1>x</h1><SeoHead title="t" description="d" path="/x" />').length, 0, "SeoHead 不应误报");
  // 好：无 h1 的页不在半径
  assert.equal(canonViolations("<div>no heading here</div>").length, 0, "无 h1 不应进半径");
});