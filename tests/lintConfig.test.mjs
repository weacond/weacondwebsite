// tests/lintConfig.test.mjs — ESLint 门禁契约（配置在场 + 零警告棘轮 + CI 挂接）。
// 背景：历史仓库零 eslint 配置，`npm run lint`（= next lint）在非交互 shell/CI 里
// 会进「生成配置」交互提示——坏脚本且无门禁。补配置清零 73 警告后，锁死以下三点防回归：
//   ① 配置存在且 extends next/core-web-vitals；② 脚本是零警告棘轮；③ CI 有挂接步骤。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("lint 契约①：.eslintrc.json 在场且 extends next/core-web-vitals", () => {
  const cfg = JSON.parse(read(".eslintrc.json"));
  assert.ok(
    (cfg.extends || []).includes("next/core-web-vitals"),
    "extends 缺 next/core-web-vitals"
  );
  assert.ok(
    Array.isArray(cfg.ignorePatterns) && cfg.ignorePatterns.includes(".next/"),
    "ignorePatterns 缺 .next/（会把构建产物扫进 lint）"
  );
});

test("lint 契约②：lint 脚本是零警告棘轮（next lint --max-warnings 0）", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.scripts.lint, /next lint/, "lint 脚本缺 next lint");
  assert.match(
    pkg.scripts.lint,
    /--max-warnings 0/,
    "lint 脚本缺 --max-warnings 0（零警告棘轮；任何新警告即红）"
  );
});

test("lint 契约③：eslint devDeps 在场 + CI deploy.yml 有 lint 门禁步骤", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.devDependencies.eslint, "缺 eslint devDependency");
  assert.ok(pkg.devDependencies["eslint-config-next"], "缺 eslint-config-next devDependency");
  const ci = read(".github/workflows/deploy.yml");
  assert.match(ci, /npm run lint/, "deploy.yml 缺 npm run lint 门禁步骤");
});

test("lint 契约④：no-undef=error（用了但未声明 bug 类门禁；实锤案例 /ai router 回归）", () => {
  const cfg = JSON.parse(read(".eslintrc.json"));
  assert.equal(cfg.rules["no-undef"], "error", "no-undef 未设为 error（lint 波 codemod 误删 useRouter 声明时零拦截）");
  assert.ok(cfg.env && cfg.env.browser && cfg.env.node, "env 缺 browser/node（no-undef 会误报 process 等）");
});