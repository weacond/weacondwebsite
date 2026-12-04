#!/usr/bin/env node
// tests/deploy/testDiscovery.test.mjs —— 锁死「子目录测试被静默漏跑」的回归
// 背景：`node --test tests/*.test.mjs` 的顶层 glob 不递归子目录；CI 曾静默跳过 tests/deploy/。
// 修复是 package.json 的 test 脚本显式列出 `tests/*.test.mjs tests/deploy/*.test.mjs`。
// 本守卫：扫出 tests/ 下所有含 *.test.mjs 的子目录，断言每个都在 test 脚本里被覆盖。
// 这样若以后新增 tests/api/ 之类子目录却忘了更新 glob，这里会【响亮失败】而非静默漏跑。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const testsDir = path.join(root, "tests");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const testScript = pkg.scripts.test || "";

// 递归收集 tests/ 下所有 *.test.mjs 的相对路径
function collect(dir, rel, out) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const sub = path.join(dir, e.name);
    const subRel = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) collect(sub, subRel, out);
    else if (/\.test\.mjs$/.test(e.name)) out.push(subRel);
  }
  return out;
}

test("package.json test 脚本覆盖所有含 *.test.mjs 的 tests/ 子目录", () => {
  const files = collect(testsDir, "tests", []);
  assert.ok(files.length > 0, "应至少发现一个测试文件");
  const dirs = new Set(files.map((f) => f.slice(0, f.lastIndexOf("/"))));
  const uncovered = [...dirs].filter(
    (d) =>
      !testScript.includes(`${d}/*.test.mjs`) &&
      !testScript.includes(`${d}/**`) &&
      !testScript.includes("tests/**/*.test.mjs"),
  );
  assert.deepEqual(
    uncovered,
    [],
    `以下测试子目录未被 package.json 的 test 脚本覆盖（会被静默跳过）：${uncovered.join(", ")}\n` +
      `请在 "test" 脚本里补 "${uncovered.join('" "*.test.mjs "')}"`,
  );
});

// 回归锚点：保证 tests/deploy/ 确实含这些守卫测试（防漏跑；新增守卫须在此登记，保持清单与实现同步）
test("tests/deploy/ 含全部守卫测试（checkDeploy/checkLeak/checkSecrets/enableR2/checkDeployVsReadiness）", () => {
  const files = collect(testsDir, "tests", []);
  for (const n of ["checkDeploy", "checkLeak", "checkSecrets", "enableR2", "checkDeployVsReadiness"]) {
    assert.ok(files.some((f) => f === `tests/deploy/${n}.test.mjs`), `缺少 tests/deploy/${n}.test.mjs`);
  }
});