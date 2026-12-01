// tests/i18nPresetLabels.guard.test.mjs — 每页 zh/en presetLabels 对齐守卫
//
// 背景（i18n 架构）：各计算器页内置 zh/en 两套 locale 对象，每套含
//   `presetLabels: { <id>: "<文案>" }` 映射；UI 渲染预设名走
//   `{ L.presetLabels[p.id] || p.label }` —— 即【该语言】的 presetLabels 优先，
//   缺则回退到预设对象的中文 `label`。
//
// 不变量：同一页 zh 与 en 的 presetLabels 必须覆盖【完全相同】的 id 集合。
// 否则：某 id 在 en 缺失 → 英文 UI 回退显示中文 `p.label`（英文页出现中文，i18n 缺陷）；
// 或在 zh 缺失 → 中文 UI 回退……（同样不一致）。这是「加了预设却漏配另一语言文案」
// 这类回归的根因，此前无守卫。本守卫逐页比对，发现漂移即 fail。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PAGES_DIR = path.join(__dirname, "..", "pages");

// 跳过 Next 内部文件与 API 路由
function isPageFile(name) {
  return /\.js$/.test(name) && !name.startsWith("_") && !name.startsWith("api") && name !== "_document.js" && name !== "_app.js";
}

// 匹配 `{` 的闭括号
function matchBrace(s, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// 从一个对象字面量块文本里抽 key（支持 `id:` 与 `"id":` 两种写法）
function keysOf(block) {
  const re = /(^|\n)\s*["']?([A-Za-z_][\w-]*)["']?\s*:/g;
  const out = new Set();
  let m;
  while ((m = re.exec(block)) !== null) out.add(m[2]);
  return out;
}

// 取某文件内所有 `presetLabels: { ... }` 块的 key 集合，按出现顺序
function presetLabelBlocks(src) {
  const blocks = [];
  let idx = 0;
  for (;;) {
    const m = src.indexOf("presetLabels:", idx);
    if (m < 0) break;
    const open = src.indexOf("{", m);
    if (open < 0) break;
    const close = matchBrace(src, open);
    if (close < 0) break;
    blocks.push(keysOf(src.slice(open + 1, close)));
    idx = close + 1;
  }
  return blocks;
}

const pageFiles = fs
  .readdirSync(PAGES_DIR)
  .filter(isPageFile)
  .sort();

test("至少解析到多页的 presetLabels（守护本测试非空转）", () => {
  const withPreset = pageFiles.filter((f) => presetLabelBlocks(fs.readFileSync(path.join(PAGES_DIR, f), "utf8")).length >= 1);
  assert.ok(withPreset.length >= 10, `应有多页使用 presetLabels，实际 ${withPreset.length}`);
});

test("每页 zh 与 en 的 presetLabels id 集合完全对齐（无单语孤标）", () => {
  const mismatches = [];
  for (const f of pageFiles) {
    const src = fs.readFileSync(path.join(PAGES_DIR, f), "utf8");
    const blocks = presetLabelBlocks(src);
    // 期望 2 块（zh + en）；若只有 1 块则该页非双语预设，跳过
    if (blocks.length < 2) continue;
    // 按出现顺序：前 2 块视为 (zh, en)。对全部块两两校验，确保任意两块对齐（容错多块）
    for (let i = 1; i < blocks.length; i++) {
      const a = blocks[0],
        b = blocks[i];
      const onlyA = [...a].filter((k) => !b.has(k));
      const onlyB = [...b].filter((k) => !a.has(k));
      if (onlyA.length || onlyB.length) {
        mismatches.push(`${f}: 块0 vs 块${i}  块0-only=[${onlyA.join(", ")}]  块${i}-only=[${onlyB.join(", ")}]`);
      }
    }
  }
  assert.deepEqual(mismatches, [], "存在 zh/en presetLabels 不对齐（单语会回退另一语文案）:\n" + mismatches.join("\n"));
});

test("presetLabels 各 id 文案非空（防止空字符串静默回退）", () => {
  const empties = [];
  for (const f of pageFiles) {
    const src = fs.readFileSync(path.join(PAGES_DIR, f), "utf8");
    // 找出 `presetLabels: { ... }` 内形如 `id: ""` 的空文案
    const re = /presetLabels:\s*({[^}]*})/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const block = m[1];
      const em = block.match(/(^|\n)\s*["']?([A-Za-z_][\w-]*)["']?\s*:\s*["']\s*["']/g);
      if (em) empties.push(`${f}: ${em.join("; ")}`);
    }
  }
  assert.deepEqual(empties, [], `存在空文案 presetLabels（会静默回退）:\n${empties.join("\n")}`);
});

// 抓 twrr.js 那类 bug：页支持英文（含 `lang === "en"`）且用了 presetLabels，
// 却只定义了单语（仅 1 个 presetLabels 块，通常是漏写 `const en = {...}`）→
// 英文模式 `L.presetLabels` 为 undefined，渲染时 `L.presetLabels[id]` 抛 TypeError 整页崩溃。
// build 不报错（SSR 默认 zh），故必须用源码守卫锁死。
test("双语页若使用 presetLabels 则必须定义中英两套（块数 ≥2，防漏 en 致英文崩溃）", () => {
  const singleLang = [];
  for (const f of pageFiles) {
    const src = fs.readFileSync(path.join(PAGES_DIR, f), "utf8");
    const bilingual = /lang\s*===\s*["']en["']/.test(src);
    const blocks = presetLabelBlocks(src);
    // 用了 presetLabels 且是双语页 → 必须 ≥2 块（zh + en）
    if (bilingual && blocks.length >= 1 && blocks.length < 2) {
      singleLang.push(f);
    }
  }
  assert.deepEqual(singleLang, [], `双语页只定义了单语 presetLabels（英文模式会因 L.presetLabels 为 undefined 崩溃）:\n${singleLang.join("\n")}`);
});

