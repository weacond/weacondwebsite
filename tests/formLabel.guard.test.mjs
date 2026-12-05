// tests/formLabel.guard.test.mjs — 守卫：带字面 id 的表单控件必须有可及名称（accessible name）
//
// 为什么有牙：屏幕阅读器对无标签控件只会念「编辑框/列表框」，视障用户无法猜字段含义
//   （真实 a11y bug 类：全站审计曾查出 pages/submit.js 的 <select id="sub-base"> 三个通道全缺，已修）。
//   本守卫锁死该不变量防回归。
//
// 可及名称三通道（任一即合法）：
//   1. 显式：文件内出现 htmlFor="<id>"（JSX）或 for="<id>"（裸 HTML）；
//   2. 内在：控件自身 aria-label / aria-labelledby；
//   3. 隐式包裹：控件被 <label>…</label> 包住（alpha.js/annuity.js 等的 <label className="block"> 写法）。
// 豁免：type=hidden/submit/button/reset（非数据输入控件）；动态 id={`…`}（无法静态匹配 htmlFor，不在半径内）。
// 实现要点：开标签结束用花括号深度感知（跳过 {...} 里的 >，同 buttonType.guard）；
//   包裹判定为「控件前最近的 <label 未闭合 且 控件后存在 </label>」的启发式（同 blankLinkRel 取向）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const CONTROL_RE = /<(input|select|textarea)(?=[\s/>])/g;
const NO_LABEL_TYPE = /type\s*=\s*["']?(hidden|submit|button|reset)\b/;

// 花括号深度感知的开标签结束位置（返回 '>' 的索引；找不到返回 -1）。
function tagEnd(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return i;
  }
  return -1;
}

function controlTags(src) {
  const out = [];
  const re = new RegExp(CONTROL_RE.source, "g");
  let m;
  while ((m = re.exec(src))) {
    const name = m[1];
    const end = tagEnd(src, m.index + name.length + 1);
    if (end === -1) continue;
    out.push({ idx: m.index, len: end - m.index + 1, tag: src.slice(m.index, end + 1) });
    re.lastIndex = end + 1;
  }
  return out;
}

// 控件是否被 <label> 包裹：前最近 <label 尚未闭合，且控件之后存在 </label>。
function wrappedInLabel(src, start, len) {
  const before = src.slice(0, start);
  const lastOpen = before.lastIndexOf("<label");
  if (lastOpen === -1) return false;
  if (before.slice(lastOpen).includes("</label>")) return false; // 已闭合 → 不是包裹关系
  return src.slice(start + len).includes("</label>");
}

// 返回该源码中「带字面 id 但三通道全缺」的表单控件违规（{line, text}）。
function labelViolations(src) {
  const out = [];
  for (const t of controlTags(src)) {
    if (NO_LABEL_TYPE.test(t.tag)) continue; // 非数据输入控件
    const idm = t.tag.match(/\bid="([^"]+)"/);
    if (!idm) continue; // 动态 id 不在静态半径内
    const id = idm[1];
    if (/aria-label/.test(t.tag) || /aria-labelledby/.test(t.tag)) continue; // 通道 2
    if (src.includes(`htmlFor="${id}"`) || src.includes(`for="${id}"`)) continue; // 通道 1
    if (wrappedInLabel(src, t.idx, t.len)) continue; // 通道 3
    const lines = src.split("\n");
    const line = src.slice(0, t.idx).split("\n").length;
    out.push({ line, text: lines[line - 1].trim().slice(0, 100) });
  }
  return out;
}

test("§a11y{formLabel} pages/+components/ 带字面 id 的表单控件均有可及名称", () => {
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
      for (const v of labelViolations(src)) all.push(`${dir}/${f}:${v.line}: ${v.text}`);
    }
  }
  assert.deepEqual(
    all,
    [],
    "存在无可及名称的表单控件（屏幕阅读器无法播报字段含义）：\n" + all.join("\n")
  );
});

// 守卫有效性（正向对照）
test("§a11y{formLabel} 守卫有效性：违规被抓出 + 三通道/豁免不误报", () => {
  // 违规：select 带字面 id 但无任何名称通道
  assert.ok(
    labelViolations('return <select id="x"><option/></select>').length >= 1,
    "无标签 select 必须被抓出"
  );
  // 通道 1：htmlFor 显式关联
  assert.equal(
    labelViolations('return <><label htmlFor="x">T</label><select id="x"/></>').length,
    0,
    "htmlFor 关联不应误报"
  );
  // 通道 2：aria-label 内在名称
  assert.equal(
    labelViolations('return <select id="x" aria-label="T"><option/></select>').length,
    0,
    "aria-label 不应误报"
  );
  // 通道 3：<label> 包裹
  assert.equal(
    labelViolizationsWrapped().length,
    0,
    "label 包裹不应误报"
  );
  // 豁免：type=hidden
  assert.equal(
    labelViolations('return <input id="tok" type="hidden" value="v"/>').length,
    0,
    "hidden 不应误报"
  );
  // 半径外：动态 id
  assert.equal(
    labelViolations("return <input id={`f-${i}`} type=\"number\"/>").length,
    0,
    "动态 id 不在静态半径内"
  );
  // 花括号深度：onChange 里 => 的 > 不截断标签（同 buttonType.guard 教训）
  assert.equal(
    labelViolations('return <select id="x" aria-label="T" onChange={(e) => set(e.target.value)}><option/></select>').length,
    0,
    "=> 不应截断标签导致 aria-label 漏识别"
  );
});

function labelViolizationsWrapped() {
  return labelViolations('return <label className="block">T<select id="x"><option/></select></label>');
}