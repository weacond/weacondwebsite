// tests/structuredDataProp.guard.test.mjs — 守卫：pages/ 给 <StructuredData> 只许传 data= prop
//
// 为什么有牙：StructuredData 组件签名是 ({ data = [] })——React 对自定义组件的未知 prop
//   静默丢弃、不报错。曾有一批 61 个页面写成 <StructuredData items={[...]} />，howTo/breadcrumb
//   JSON-LD 因此从未输出过（页面看似正常、搜索引擎拿到的却是无结构化数据），属静默失败。
//   已批量修复为 data=，本守卫锁死该不变量防回归。
//
// 边界：只查 pages/ 下 <StructuredData 的 props；components/StructuredData.js 自身豁免。
//   data= 的单对象/数组两种形态都合法（组件内 Array.isArray 兜底）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesDir = path.join(root, "pages");

// 找出某页源码里所有 <StructuredData ...> 开标签（可能跨行到第一个 > 为止）的 props 文本。
function structuredDataTags(src) {
  const out = [];
  const re = /<StructuredData\b/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const start = m.index;
    const end = src.indexOf(">", start);
    if (end === -1) continue;
    out.push(src.slice(start, end + 1));
  }
  return out;
}

test("§structuredData{prop} 全站 <StructuredData> 不得传未知 prop（items= 等会被静默丢弃）", () => {
  const files = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".js"));
  assert.ok(files.length >= 50, `应扫描到大量页面（实际 ${files.length}）`);
  const violations = [];
  let scanned = 0;
  for (const f of files) {
    const src = fs.readFileSync(path.join(pagesDir, f), "utf8");
    for (const tag of structuredDataTags(src)) {
      scanned++;
      // 合法 prop 只有 data=；出现其它 xxx=（排除 JSX 表达式内部）即违规
      const bad = tag.match(/\b(?!data=)([a-zA-Z-]+)=/g);
      if (bad) violations.push(`  ${f}: ${bad.join(", ")} → ${tag.split("\n")[0].trim()}`);
    }
  }
  assert.ok(scanned >= 50, `应扫描到大量 <StructuredData> 标签（实际 ${scanned}）`);
  assert.deepEqual(violations, [], "存在未知 prop（React 静默丢弃 → JSON-LD 为空）：\n" + violations.join("\n"));
});

test("§structuredData{prop} 正向对照：旧 bug 形态被识破、规范形态不误报", () => {
  // 旧 bug 形态（items=）必须被抓出
  const bad = structuredDataTags('      <StructuredData items={[\n        howToLd(a, b, "/x"),\n      ]} />');
  assert.equal(bad.length, 1);
  assert.match(bad[0], /\bitems=/);
  // 规范形态（data= 单行 / 多行）不得误报
  const good1 = structuredDataTags('      <StructuredData data={[a, b]} />');
  assert.equal(good1.length, 1);
  assert.doesNotMatch(good1[0], /\b(?!data=)([a-zA-Z-]+)=/g);
  const good2 = structuredDataTags('      <StructuredData\n        data={[\n          a(),\n        ]}\n      />');
  assert.equal(good2.length, 1);
  assert.doesNotMatch(good2[0], /\b(?!data=)([a-zA-Z-]+)=/g);
});