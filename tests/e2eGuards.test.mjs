// tests/e2eGuards.test.mjs — E2E 基建守卫（§0{sss}）
//
// Playwright 套件本身由 `npm run test:e2e` 跑（需 chromium + next start），
// 不进 node --test 主链路（浏览器依赖重、CI 外易抖动）。本文件守卫「基建形状」：
// 配置文件存在且指向正确、npm scripts 就位、每个 spec 引用的页面真实存在、
// .gitignore 忽略产物——spec 漂移到已删除/改名的页面时这里先红，E2E 后红。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

test("playwright.config.mjs 存在且形状正确（testDir/webServer/ chromium 单项目）", () => {
  assert.ok(existsSync(join(ROOT, "playwright.config.mjs")), "配置文件缺失");
  const cfg = read("playwright.config.mjs");
  assert.match(cfg, /testDir:\s*"\.\/e2e"/, "testDir 应指向 ./e2e");
  assert.match(cfg, /next start/, "webServer 应服务已构建产物（next start）");
  assert.match(cfg, /name:\s*"chromium"/, "仅 chromium 项目（小而稳原则）");
  assert.match(cfg, /reuseExistingServer/, "本地应复用已运行的服务器");
});

test("package.json scripts：test:e2e + e2e:install 就位", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts["test:e2e"], "playwright test");
  assert.equal(pkg.scripts["e2e:install"], "playwright install chromium");
  assert.ok(pkg.devDependencies["@playwright/test"], "@playwright/test 应为 devDependency");
});

test("e2e/ 规格文件存在且 goto 的页面全部真实存在", () => {
  const files = readdirSync(join(ROOT, "e2e")).filter((f) => f.endsWith(".spec.mjs"));
  assert.ok(files.length >= 4, `规格文件过少（${files.length}），E2E 覆盖被削减`);
  const slugs = new Set();
  for (const f of files) {
    const src = readFileSync(join(ROOT, "e2e", f), "utf8");
    for (const m of src.matchAll(/page\.goto\("\/([a-z0-9-]+)"\)/g)) slugs.add(m[1]);
  }
  assert.ok(slugs.size >= 5, `spec 引用的页面过少（${slugs.size}）`);
  for (const s of slugs) {
    assert.ok(existsSync(join(ROOT, "pages", `${s}.js`)), `spec 引用了不存在的页面 /${s}`);
  }
});

test(".gitignore 忽略 Playwright 产物（test-results/ playwright-report/）", () => {
  const gi = read(".gitignore");
  assert.match(gi, /test-results\//);
  assert.match(gi, /playwright-report\//);
});