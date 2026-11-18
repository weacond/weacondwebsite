// tests/onboardingTrigger.test.mjs — 任务→onboarding 序列日 + 邮件触发载荷（手册 §7）
import assert from "node:assert/strict";
import {
  nextOnboardingDay,
  buildOnboardingNotifyPayload,
  notifyOnboardingProgress,
  MAX_DAY,
} from "../lib/onboardingTrigger.js";

const tests = [];
let passed = 0;
const t = (name, fn) => tests.push([name, fn]);

// ── 任务 → 日 ──
t("nextOnboardingDay：空任务 → Day0（欢迎）", () => {
  assert.equal(nextOnboardingDay({}), 0);
  assert.equal(nextOnboardingDay(null), 0);
});
t("nextOnboardingDay：单个任务解锁对应日", () => {
  assert.equal(nextOnboardingDay({ seenSignals: true }), 1);
  assert.equal(nextOnboardingDay({ seenTutorial: true }), 2);
  assert.equal(nextOnboardingDay({ trades: 1 }), 3);
  assert.equal(nextOnboardingDay({ trades: 0 }), 0, "0 笔不算解锁");
});
t("nextOnboardingDay：取已解锁最高日；夹到 [0,6]", () => {
  assert.equal(nextOnboardingDay({ seenSignals: true, seenTutorial: true, trades: 5 }), 3);
  assert.ok(nextOnboardingDay({ seenSignals: true, seenTutorial: true, trades: 1 }) <= MAX_DAY);
});

// ── 载荷 ──
t("buildOnboardingNotifyPayload：template=onboarding + day + name(trim) + lang(默认 zh)", () => {
  const p = buildOnboardingNotifyPayload({ seenTutorial: true });
  assert.equal(p.template, "onboarding");
  assert.equal(p.day, 2);
  assert.equal(p.lang, "zh");
  const p2 = buildOnboardingNotifyPayload({}, { name: "  K  ", lang: "en" });
  assert.equal(p2.name, "K");
  assert.equal(p2.lang, "en");
});

// ── 触发（mock fetch）──
t("notifyOnboardingProgress：有 fetch → 尽力发，回 {sent,day}", async () => {
  let captured = null;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return { ok: true };
  };
  const r = await notifyOnboardingProgress({ seenSignals: true }, { fetchImpl, endpoint: "/api/send-digest" });
  assert.equal(r.sent, true);
  assert.equal(r.day, 1);
  assert.ok(/\/api\/send-digest/.test(captured.url));
  assert.ok(/onboarding/.test(captured.init.body));
});
t("notifyOnboardingProgress：无 fetch（SSR）→ 静默 no_fetch，不抛", async () => {
  const r = await notifyOnboardingProgress({ seenSignals: true }, { fetchImpl: null });
  assert.equal(r.sent, false);
  assert.equal(r.reason, "no_fetch");
});
t("notifyOnboardingProgress：网络错误 → sent:false 不抛", async () => {
  const fetchImpl = async () => {
    throw new Error("network");
  };
  const r = await notifyOnboardingProgress({}, { fetchImpl });
  assert.equal(r.sent, false);
  assert.equal(r.reason, "network");
});

t("notifyOnboardingProgress：opts.to 非空才附加到载荷；空/缺失不附", async () => {
  let captured = null;
  const fetchImpl = async (_url, init) => { captured = init; return { ok: true }; };
  await notifyOnboardingProgress({}, { fetchImpl, to: "  a@b.com  " });
  assert.equal(JSON.parse(captured.body).to, "a@b.com", "trim 后附加");
  await notifyOnboardingProgress({}, { fetchImpl, to: "   " });
  assert.ok(!("to" in JSON.parse(captured.body)), "空白 to 不附");
});

(async () => {
  for (const [name, fn] of tests) {
    await fn();
    passed++;
    console.log("  ✓ " + name);
  }
  console.log(`\n  ${passed} tests passed`);
})();

