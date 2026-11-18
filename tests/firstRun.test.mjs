// tests/firstRun.test.mjs — 新手引导（手册 §7「完美的引导新手的系统」）纯函数 / 双语 / 门控。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ORIENTATION_STEPS,
  ORIENTATION_STORAGE_KEY,
  isOrientationSeen,
  markOrientationSeen,
  getOrientation,
} from "../lib/firstRun.js";

// 内存 storage 模拟
const makeStorage = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    _m: m,
  };
};

test("ORIENTATION_STEPS：3 步、含 icon/href/双语 zh·en", () => {
  assert.equal(ORIENTATION_STEPS.length, 3);
  for (const s of ORIENTATION_STEPS) {
    assert.equal(typeof s.icon, "string");
    assert.ok(s.href.startsWith("/"), `href 应站内: ${s.href}`);
    assert.equal(typeof s.zh.title, "string");
    assert.equal(typeof s.zh.body, "string");
    assert.equal(typeof s.en.title, "string");
    assert.equal(typeof s.en.body, "string");
  }
});

test("storage key 固定、非空", () => {
  assert.equal(typeof ORIENTATION_STORAGE_KEY, "string");
  assert.ok(ORIENTATION_STORAGE_KEY.startsWith("weacond_orientation_seen"));
});

test("门控：未见 → isOrientationSeen false；标记后 → true", () => {
  const s = makeStorage();
  assert.equal(isOrientationSeen(s), false);
  assert.equal(markOrientationSeen(s), true);
  assert.equal(isOrientationSeen(s), true);
});

test("门控：缺省 / 无 storage → 安全默认（未见 / 不写、不抛错）", () => {
  assert.equal(isOrientationSeen(undefined), false);
  assert.equal(isOrientationSeen(null), false);
  assert.equal(markOrientationSeen(undefined), false);
  // 无 getItem 的对象 → 安全默认
  assert.equal(isOrientationSeen({}), false);
  assert.equal(markOrientationSeen({}), false);
});

test("门控：storage 抛异常 → 不冒泡、安全默认", () => {
  const boom = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
  };
  assert.equal(isOrientationSeen(boom), false);
  assert.equal(markOrientationSeen(boom), false);
});

test("getOrientation：zh / en 双语文案不同、3 步、CTA 站内", () => {
  const zh = getOrientation("zh");
  const en = getOrientation("en");
  assert.equal(zh.steps.length, 3);
  assert.equal(en.steps.length, 3);
  assert.notEqual(zh.title, en.title, "标题应双语不同");
  assert.notEqual(zh.steps[0].title, en.steps[0].title, "步骤标题应双语不同");
  // 主 CTA + 各步骤 href 均为站内
  assert.ok(zh.primaryCta.href.startsWith("/"), "主 CTA 站内");
  for (const step of [...zh.steps, ...en.steps]) assert.ok(step.href.startsWith("/"), `步骤 href 站内: ${step.href}`);
});

test("getOrientation：降焦虑安心话（免费/随时退/不碰真金白银）", () => {
  const zh = getOrientation("zh");
  assert.match(zh.reassurance, /免费/);
  assert.match(zh.reassurance, /随时取消/);
  assert.match(zh.reassurance, /模拟盘/);
  const en = getOrientation("en");
  assert.match(en.reassurance, /Free/i);
  assert.match(en.reassurance, /Cancel anytime/i);
  assert.match(en.reassurance, /no real money/i);
});

test("getOrientation：未知 lang 归一到中文默认", () => {
  const odd = getOrientation("fr");
  assert.equal(odd.title, getOrientation("zh").title);
});

test("getOrientation：不污染 ORIENTATION_STEPS 事实源（深拷贝）", () => {
  const before = JSON.stringify(ORIENTATION_STEPS);
  getOrientation("zh");
  getOrientation("en");
  assert.equal(JSON.stringify(ORIENTATION_STEPS), before, "事实源未被改动");
});
