// tests/firstRun.test.mjs — 新手引导（手册 §7「完美的引导新手的系统」）纯函数 / 双语 / 门控。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ORIENTATION_STEPS,
  ORIENTATION_STORAGE_KEY,
  isOrientationSeen,
  markOrientationSeen,
  getOrientation,
  ONBOARDING_INTENTS,
  getIntentTargets,
  matchIntent,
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

// ── §0r 意图层守卫（「你为何而来?」个性化入口）──
test("ONBOARDING_INTENTS：5 意图、id 唯一、href 均站内、双语 label/why 非空", () => {
  assert.equal(ONBOARDING_INTENTS.length, 5);
  const ids = ONBOARDING_INTENTS.map((i) => i.id);
  assert.equal(new Set(ids).size, 5, "意图 id 不应重复");
  for (const it of ONBOARDING_INTENTS) {
    assert.ok(it.icon, "意图应带 icon");
    assert.ok(it.href.startsWith("/"), `意图 href 应站内: ${it.href}`);
    for (const L of ["zh", "en"]) {
      assert.ok(typeof it[L].label === "string" && it[L].label.trim(), `${L} label 非空`);
      assert.ok(typeof it[L].why === "string" && it[L].why.trim(), `${L} why 非空`);
    }
  }
});

test("getIntentTargets：zh/en 双语不同、数量一致、不污染事实源", () => {
  const zh = getIntentTargets("zh");
  const en = getIntentTargets("en");
  assert.equal(zh.length, 5);
  assert.equal(en.length, 5);
  assert.notEqual(zh[0].label, en[0].label, "意图 label 应双语不同");
  assert.notEqual(zh[0].why, en[0].why, "意图 why 应双语不同");
  const before = JSON.stringify(ONBOARDING_INTENTS);
  getIntentTargets("zh");
  getIntentTargets("en");
  assert.equal(JSON.stringify(ONBOARDING_INTENTS), before, "事实源未被改动");
});

test("matchIntent：已知意图 → 其 href、fallback=false、双语 why 不同", () => {
  for (const it of ONBOARDING_INTENTS) {
    const zh = matchIntent(it.id, "zh");
    const en = matchIntent(it.id, "en");
    assert.equal(zh.href, it.href, `${it.id} 应路由到 ${it.href}`);
    assert.equal(zh.fallback, false, `已知意图 ${it.id} 不应走回退`);
    // 按 lang 本地化：zh 调用取中文、en 调用取英文，二者应不同
    assert.notEqual(zh.why, en.why, `${it.id} 的 why 应双语不同`);
    assert.equal(zh.why, it.zh.why, `${it.id} why 应取中文`);
    assert.equal(en.why, it.en.why, `${it.id} why 应取英文`);
  }
});

test("matchIntent：未知意图 → 价值优先回退 /signals、fallback=true、绝不抛错", () => {
  const out = matchIntent("__no_such_intent__", "zh");
  assert.equal(out.href, "/signals", "回退应为价值优先入口 /signals");
  assert.equal(out.fallback, true, "回退应标记 fallback=true");
  assert.ok(out.why && out.why.trim(), "回退也需有 why");
  assert.doesNotThrow(() => matchIntent(undefined, "en"), "未知意图绝不抛错");
  // 价值优先：回退是 /signals（价值），不是 /pricing（销售）
  assert.notEqual(out.href, "/pricing", "回退不该是销售页");
});

test("意图层 i18n：en 文案零 CJK（防中英串台）", () => {
  const cjk = /[一-鿿]/;
  for (const it of getIntentTargets("en")) {
    assert.ok(!cjk.test(it.label), `en 意图 label 含 CJK: ${it.label}`);
    assert.ok(!cjk.test(it.why), `en 意图 why 含 CJK: ${it.why}`);
  }
  // 回退文案 en 也应无 CJK
  assert.ok(!cjk.test(matchIntent("__x__", "en").why), "en 回退 why 含 CJK");
});

// 诚实守卫（守站点「反幻觉:不编造收益/评分」）：意图 why 不得含虚构社会证明。
test("意图层诚实：why 不含虚构社会证明（数字+users/reviews/★/testimonial）", () => {
  const fakeProof =
    /(\d[\d,]*\+?\s*(?:users?|reviews?|ratings?|customers?|members))|★|testimonial/i;
  for (const L of ["zh", "en"]) {
    for (const it of getIntentTargets(L)) {
      assert.ok(!fakeProof.test(it.why), `${L} 意图 ${it.id} 的 why 疑似虚构社会证明: ${it.why}`);
    }
  }
});

// ── §0r2 copilot 能力诚实披露（引导「automate」意图不得误导成「随便就能本地跑」）──
test("「automate」意图 why 诚实披露设备要求 + 云端降级（防回归成误导）", () => {
  const zh = matchIntent("automate", "zh").why;
  const en = matchIntent("automate", "en").why;
  // 必须提及 WebGPU + 云端降级，与 /copilot 真实行为(lib/ai.js / lib/modelRecommend.js)一致
  assert.ok(/WebGPU/i.test(zh) && /云端/.test(zh), `zh why 应披露 WebGPU/云端: ${zh}`);
  assert.ok(/WebGPU/i.test(en) && /cloud/i.test(en), `en why 应披露 WebGPU/cloud: ${en}`);
  // 诚实:同时说明「诊断任意设备可用」(纯 JS,不需 WebGPU),不夸大成「全部本地」
  assert.ok(/诊断/.test(zh) && /any device/i.test(en), "应说明诊断任意设备可用");
  // 仍守反幻觉:不含虚构数字/评分
  const fakeProof = /(\d[\d,]*\+?\s*(?:users?|reviews?|ratings?|customers?|members))|★|testimonial/i;
  assert.ok(!fakeProof.test(zh) && !fakeProof.test(en), "automate why 不得含虚构社会证明");
});
