// tests/buttonType.guard.test.mjs — 守卫：每个位于 <form> 内的 <button> 必须显式声明 type=
//
// 为什么有牙：HTML 中 <button> 缺 type 时默认 type="submit"。若该 button 恰在某个
//   <form onSubmit={...}> 内且本意不是提交，则点击它会在 onClick 之外【额外触发一次表单提交】
//   —— 造成意料外的导航/请求/数据提交（真实 bug 类）。本项目 6 个 <form> 的提交按钮均已正确
//   标 type="submit"，非提交的辅助按钮（刷新/预设等）都在 <form> 之外，故当前 0 违规。
//   本守卫锁死该不变量，防未来回归。
//
// 实现要点：用「花括号深度感知」定位 <button> 开标签的结束 >，以正确处理 onClick={() => ...}
//   里的 => 中的 >（朴素 indexOf(">") 会被 => 截断，造成误判）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 从 src[startIdx]（指向某标签的 '<'）解析出「开标签」字符串，停在 brace 深度 0 且不在字符串内的第一个 '>'。
function extractTagOpen(src, startIdx) {
  let i = startIdx;
  let depth = 0;
  let inStr = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      inStr = c;
      continue;
    }
    if (c === "{") {
      depth++;
      continue;
    }
    if (c === "}") {
      if (depth > 0) depth--;
      continue;
    }
    if (c === ">" && depth === 0) return src.slice(startIdx, i + 1);
  }
  return src.slice(startIdx);
}

// 返回该源码中「位于 <form> 内但缺 type= 的 <button>」违规列表（{snippet}）。
function buttonTypeViolations(src) {
  const violations = [];
  const formRe = /<form\b/gi;
  let fm;
  while ((fm = formRe.exec(src)) !== null) {
    const formOpen = extractTagOpen(src, fm.index);
    const afterOpen = fm.index + formOpen.length;
    const closeIdx = src.indexOf("</form", afterOpen);
    const formBody = src.slice(afterOpen, closeIdx < 0 ? src.length : closeIdx);
    const btnRe = /<button\b/gi;
    let bm;
    while ((bm = btnRe.exec(formBody)) !== null) {
      const btnOpen = extractTagOpen(formBody, bm.index);
      if (!/type\s*=\s*["'{]/.test(btnOpen)) {
        violations.push(btnOpen.trim().replace(/\s+/g, " ").slice(0, 120));
      }
    }
    formRe.lastIndex = closeIdx < 0 ? src.length : closeIdx + 6;
  }
  return violations;
}

test("§a11y{buttonType} 全站 <form> 内的 <button> 均声明 type=（防隐式 submit 回归）", () => {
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
      const v = buttonTypeViolations(src);
      for (const s of v) all.push(`${dir}/${f}: ${s}`);
    }
  }
  assert.deepEqual(all, [], "存在 <form> 内未声明 type 的 <button>（点击会隐式提交表单）：\n" + all.join("\n"));
});

// 守卫有效性（正向对照）：缺 type 必被抓出；带 type 且 onClick 含 => 不误报
test("§a11y{buttonType} 守卫有效性：缺 type 被抓出 + => 不被误判为标签结束", () => {
  // 缺 type 的 button 在 form 内 → 违规
  const bad =
    '<form onSubmit={submit}>' +
    '<button onClick={() => doThing()}>go</button>' +
    "</form>";
  assert.ok(buttonTypeViolations(bad).length >= 1, "缺 type= 的 form 内 button 必须被抓出");

  // 带 type 且 onClick 含 => 的 button → 不应误报（证明 brace 感知正确，未被 => 截断）
  const good =
    '<form onSubmit={submit}>' +
    '<button type="button" onClick={() => doThing()}>go</button>' +
    "</form>";
  assert.equal(buttonTypeViolations(good).length, 0, "type= 齐备 + => 不应误报");

  // type 以 JSX 表达式形式出现也认作已声明
  const goodExpr =
    '<form onSubmit={submit}>' +
    '<button type={kind} onClick={() => x}>go</button>' +
    "</form>";
  assert.equal(buttonTypeViolations(goodExpr).length, 0, "type={...} 表达式形式应被识别为已声明");

  // 表单外的 button 缺 type 不算违规（无 form 兜底）
  const outside = '<button onClick={() => x}>go</button>';
  assert.equal(buttonTypeViolations(outside).length, 0, "form 外的 button 不受此守卫约束");
});
