import { test } from "node:test";
import assert from "node:assert/strict";
import { THEMES, resolveEffectiveTheme, normalizeTheme } from "../lib/theme.js";

// 显式偏好优先于系统偏好
test("resolveEffectiveTheme: 'light' 忽略系统偏好 → light", () => {
  assert.equal(resolveEffectiveTheme("light", true), "light");
  assert.equal(resolveEffectiveTheme("light", false), "light");
});

test("resolveEffectiveTheme: 'dark' 忽略系统偏好 → dark", () => {
  assert.equal(resolveEffectiveTheme("dark", true), "dark");
  assert.equal(resolveEffectiveTheme("dark", false), "dark");
});

// 'system' 跟随系统偏好
test("resolveEffectiveTheme: 'system' + prefersDark=true → dark", () => {
  assert.equal(resolveEffectiveTheme("system", true), "dark");
});
test("resolveEffectiveTheme: 'system' + prefersDark=false → light", () => {
  assert.equal(resolveEffectiveTheme("system", false), "light");
});

// 缺失/非法值一律安全回退到系统偏好（绝不抛异常）
test("resolveEffectiveTheme: 缺失/非法 → 回退 prefersDark", () => {
  assert.equal(resolveEffectiveTheme(undefined, true), "dark");
  assert.equal(resolveEffectiveTheme(null, false), "light");
  assert.equal(resolveEffectiveTheme("garbage", true), "dark");
  assert.equal(resolveEffectiveTheme("", false), "light");
});

// THEMES 恰为三种合法值
test("THEMES 恰含 light/dark/system 三种", () => {
  assert.deepEqual([...THEMES].sort(), ["dark", "light", "system"]);
});

// normalizeTheme：合法值保留，非法值回退 'system'
test("normalizeTheme: 合法值原样、非法值回退 system", () => {
  assert.equal(normalizeTheme("dark"), "dark");
  assert.equal(normalizeTheme("light"), "light");
  assert.equal(normalizeTheme("system"), "system");
  assert.equal(normalizeTheme(undefined), "system");
  assert.equal(normalizeTheme(null), "system");
  assert.equal(normalizeTheme("DARK"), "system"); // 大小写敏感
  assert.equal(normalizeTheme("dark "), "system"); // 带空格不算合法
  assert.equal(normalizeTheme(""), "system");
});
