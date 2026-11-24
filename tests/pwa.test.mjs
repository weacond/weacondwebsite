// tests/pwa.test.mjs — lib/pwa.js 单元测试
// 核心不变量：PWA 可安装性必须「真可装」——占位符图标/缺字段/无 SW 一律不可装，绝不谎报可装。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  THEME_COLOR,
  BACKGROUND_COLOR,
  APP_SHELL,
  CACHE_NAME,
  REQUIRED_ICON_SIZES,
  validateManifest,
  installabilityCheck,
  cachePlan,
} from "../lib/pwa.js";

const GOOD_MANIFEST = {
  name: "Weacond",
  short_name: "Weacond",
  start_url: "/",
  display: "standalone",
  theme_color: THEME_COLOR,
  background_color: BACKGROUND_COLOR,
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

test("validateManifest：合法清单通过", () => {
  const r = validateManifest(GOOD_MANIFEST);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
});

test("validateManifest：缺关键字段被列明", () => {
  const r = validateManifest({ name: "x", display: "standalone" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.join(",").includes("short_name"));
  assert.ok(r.errors.join(",").includes("start_url"));
  assert.ok(r.errors.join(",").includes("icons"));
});

test("validateManifest：非对象 → ok:false", () => {
  assert.equal(validateManifest(null).ok, false);
  assert.equal(validateManifest("nope").ok, false);
});

test("validateManifest：display 非法被拒", () => {
  assert.equal(validateManifest({ ...GOOD_MANIFEST, display: "fullscreen" }).ok, false);
});

test("installabilityCheck：齐全 + 有 SW → 可安装", () => {
  const r = installabilityCheck({
    manifest: GOOD_MANIFEST,
    iconSizes: [192, 512],
    hasServiceWorker: true,
  });
  assert.equal(r.installable, true);
  assert.deepEqual(r.missing, []);
  assert.equal(r.hasMaskable, true);
});

test("installabilityCheck：占位符(无 512 图标) → 不可安装且列明缺口", () => {
  // 模拟旧仓库：图标是占位符，实际只有 192 没有 512
  const r = installabilityCheck({
    manifest: GOOD_MANIFEST,
    iconSizes: [192],
    hasServiceWorker: true,
  });
  assert.equal(r.installable, false);
  assert.ok(r.missing.includes("icon-512"));
});

test("installabilityCheck：无 SW → 即使其余齐全也不可安装(fail-closed)", () => {
  const r = installabilityCheck({
    manifest: GOOD_MANIFEST,
    iconSizes: [192, 512],
    hasServiceWorker: false,
  });
  assert.equal(r.installable, false);
  assert.ok(r.missing.length >= 0); // 缺口可能为空，但 installable 仍须 false
});

test("installabilityCheck：缺 theme/background → 列明", () => {
  const r = installabilityCheck({
    manifest: { ...GOOD_MANIFEST, theme_color: "", background_color: "" },
    iconSizes: [192, 512],
    hasServiceWorker: true,
  });
  assert.equal(r.installable, false);
  assert.ok(r.missing.includes("theme_color"));
  assert.ok(r.missing.includes("background_color"));
});

test("REQUIRED_ICON_SIZES 覆盖 192 与 512（可安装性最小集）", () => {
  assert.deepEqual(REQUIRED_ICON_SIZES.slice().sort(), [192, 512]);
});

test("cachePlan：含关键路由 + stale-while-revalidate + 不缓存 API", () => {
  const p = cachePlan();
  assert.equal(p.strategy, "stale-while-revalidate");
  assert.equal(p.cacheName, CACHE_NAME);
  assert.equal(p.cacheApi, false);
  for (const r of ["/", "/ebooks", "/pricing"]) {
    assert.ok(p.routes.includes(r), `routes 含 ${r}`);
  }
});

test("APP_SHELL 非空且含首页", () => {
  assert.ok(Array.isArray(APP_SHELL) && APP_SHELL.length > 0);
  assert.ok(APP_SHELL.includes("/"));
});
