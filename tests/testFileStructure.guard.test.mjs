// tests/testFileStructure.guard.test.mjs — 测试文件结构守卫（§0{bbbb}）
//
// 背景教训：9 个测试文件曾各缺 test 回调结尾的 `});`，后续 test 被吞成前一个
// test 的嵌套子测试。Node 24 runner 容忍（本地全绿假象），Node 20 runner 在父
// 测试结束时取消子测试（cancelledByParent）——CI（当时钉 Node 20）连续 31 次红、
// 本地一直绿。本守卫用 acorn AST 精确扫描全部测试文件：任何 test(...) 调用
// 不得嵌套在另一个 test(...) 回调体内（嵌套 = 吞并 = cancelledByParent）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as acorn from "acorn";

const ROOT = join(import.meta.dirname, "..");

function collectTestFiles(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) collectTestFiles(p, out);
    else if (e.name.endsWith(".test.mjs")) out.push(p);
  }
  return out;
}

// 找 AST 中全部 test(...) 调用的节点，并标记「父调用回调体内嵌套 test」的违规
function findNestedTestViolations(src, fileName) {
  const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", locations: true });
  const offenders = [];
  const isTestCall = (node) =>
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "test";
  // 收集顶层语句里的 test 调用，遍历每个 test 调用的实参（回调）内部
  const walk = (node, insideTest) => {
    if (!node || typeof node.type !== "string") return;
    if (isTestCall(node)) {
      if (insideTest && node.loc) offenders.push(`${fileName}:${node.loc.start.line}`);
      for (const arg of node.arguments) walk(arg, true);
      return; // test 调用内部不再向外找（已整体处理）
    }
    for (const key of Object.keys(node)) {
      if (key === "type" || key === "loc" || key === "start" || key === "end") continue;
      const v = node[key];
      if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && walk(c, insideTest));
      else if (v && typeof v.type === "string") walk(v, insideTest);
    }
  };
  walk(ast, false);
  return offenders;
}

test("测试文件结构：无嵌套 test( 吞并（cancelledByParent 教训，AST 精确）", () => {
  const files = collectTestFiles(join(ROOT, "tests"));
  assert.ok(files.length >= 250, `测试文件数量异常少（${files.length}），扫描被削减`);
  const offenders = [];
  for (const f of files) {
    offenders.push(...findNestedTestViolations(readFileSync(f, "utf8"), f.replace(ROOT, "")));
  }
  assert.deepEqual(offenders, [], `嵌套 test( 调用（父 test 缺 }); 吞并后续测试）：\n${offenders.join("\n")}`);
});