import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pagesDir = join(__dirname, "..", "pages");

// §i18n{parity} 守卫：全站每个页面的 `const zh` / `const en` 顶层 key 必须对称。
// 任一 key 只出现在一个语言（漏译）会让该页在另一语言下渲染 undefined（坏 UX，且无声）。
// 解析器花括号深度 + 字符串 + 注释感知，避免行内紧凑写法 / 嵌套 / 英文散文冒号 / 注释文本的假阳性。
function topLevelKeys(source, varName) {
  const marker = "const " + varName + " = {";
  const at = source.indexOf(marker);
  if (at < 0) return null;
  let i = source.indexOf("{", at);
  let depth = 0;
  let inStr = null; // '"', "'", "`"
  let buf = "";
  const set = new Set();
  const idChar = (c) => /[A-Za-z0-9_$]/.test(c);
  for (let j = i; j < source.length; j++) {
    const c = source[j];
    if (inStr) {
      if (c === "\\") {
        j++;
        continue;
      }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      inStr = c;
      continue;
    }
    if (c === "/" && source[j + 1] === "/") {
      while (j < source.length && source[j] !== "\n") j++;
      buf = "";
      continue;
    }
    if (c === "/" && source[j + 1] === "*") {
      j++;
      while (j < source.length && !(source[j] === "*" && source[j + 1] === "/")) j++;
      buf = "";
      continue;
    }
    if (c === "{") {
      depth++;
      if (depth === 1) buf = "";
      continue;
    }
    if (c === "}") {
      depth--;
      if (depth === 0) return set;
      buf = "";
      continue;
    }
    if (depth === 1) {
      if (idChar(c)) buf += c;
      else if (c === ":") {
        if (buf) {
          set.add(buf);
          buf = "";
        }
      } else if (c === " " || c === "\t" || c === "\n") {
        /* 保留 buf，容忍 "key :" */
      } else buf = "";
    }
  }
  return set;
}

test("§i18n{parity} 全站 zh/en 顶层 key 对称（无漏译 → 无 undefined 渲染）", () => {
  const files = readdirSync(pagesDir).filter((x) => x.endsWith(".js"));
  assert.ok(files.length >= 50, "应扫描到大量页面（实际 " + files.length + "）");
  const gaps = [];
  let scanned = 0;
  for (const f of files) {
    const s = readFileSync(join(pagesDir, f), "utf8");
    const zset = topLevelKeys(s, "zh");
    const eset = topLevelKeys(s, "en");
    if (!zset || !eset) continue; // 页面无 zh/en 块 → 跳过
    scanned++;
    const onlyZh = [...zset].filter((k) => !eset.has(k));
    const onlyEn = [...eset].filter((k) => !zset.has(k));
    if (onlyZh.length || onlyEn.length) {
      gaps.push(
        "  " +
          f +
          (onlyZh.length ? "\n    仅 zh（en 缺）: " + onlyZh.join(", ") : "") +
          (onlyEn.length ? "\n    仅 en（zh 缺）: " + onlyEn.join(", ") : "")
      );
    }
  }
  assert.ok(scanned >= 50, "至少扫描到 50 个含 zh/en 的页面（实际 " + scanned + "）");
  assert.deepEqual(
    gaps,
    [],
    "存在 zh/en 顶层 key 不对称（漏译会导致 undefined 渲染）：\n" + gaps.join("\n")
  );
});

// 守卫有效性：故意不对称的 fixture 必须被抓出，否则守卫无意义
test("§i18n{parity} 守卫有效性：不对称 fixture 被抓出 + 注释/行内键不误报", () => {
  const asymmetric =
    "const zh = {\n  a: 'x',\n  b: 'y', // 行内注释 b\n  c: 'z',\n};\n" +
    "const en = {\n  a: 'x',\n  c: 'z',\n};\n"; // en 漏 b
  const zset = topLevelKeys(asymmetric, "zh");
  const eset = topLevelKeys(asymmetric, "en");
  assert.deepEqual([...zset].sort(), ["a", "b", "c"], "zh 解析出 a,b,c（注释文本不入 key）");
  assert.deepEqual([...eset].sort(), ["a", "c"], "en 解析出 a,c");
  assert.ok(![...zset].every((k) => eset.has(k)), "不对称必须被检出（en 缺 b）");

  // 对称 + 行内紧凑 + 注释 的 fixture 不应误报
  const symmetric =
    "const zh = {\n  p: '1', q: '2',\n  /* 块注释 */ r: '3',\n};\n" +
    "const en = {\n  p: '1',\n  q: '2',\n  r: '3',\n};\n";
  const zs = topLevelKeys(symmetric, "zh");
  const es = topLevelKeys(symmetric, "en");
  assert.deepEqual([...zs].sort(), ["p", "q", "r"], "行内紧凑 + 块注释仍正确解析出 p,q,r");
  assert.deepEqual([...zs].sort(), [...es].sort(), "对称 fixture 应判为对称");
});
