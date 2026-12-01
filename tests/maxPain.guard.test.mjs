// tests/maxPain.guard.test.mjs — Max Pain 最大痛点（lib/maxPain.js）理论不变量
//
// 锁定：
//   ① 对称 OI(bell, skew=0) → 痛点≈spot（钟形关于 spot 对称，加权中心=spot）
//   ② 偏斜单调：oiSkew 从 -1→1，痛点单调下降（看多偏重→痛点下移）
//   ③ 看多偏重→痛点<spot；看跌偏重→痛点>spot
//   ④ buildStrikes 升序且在 spot×(1±pct) 内；spot≤0→空
//   ⑤ oiProfile：bell 在 ATM 最重；uniform 全 1
//   ⑥ totalIntrinsic：低价时 put 主导、高价时 call 主导、S=K→0；contractSize 非法回退 100
//   ⑦ 非法 spot→valid:false；绝不抛
//   ⑧ 反空测：call/put 偏重痛点显著不同（断言非平凡）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  maxPain,
  buildStrikes,
  oiProfile,
  totalIntrinsic,
  MAXPAIN_PRESETS,
} from "../lib/maxPain.js";

// ① 对称 OI → 痛点≈spot
test("① 对称 OI(bell, skew=0) → 痛点≈spot", () => {
  const r = maxPain({ spot: 100, oiSkew: 0, oiModel: "bell" });
  assert.ok(r.valid);
  assert.ok(Math.abs(r.maxPain - 100) < 1, `痛点=${r.maxPain}，应≈100`);
  assert.ok(Math.abs(r.driftPct) < 1, "对称偏移应 <1%");
});

// ② 偏斜单调：skew -1→1，痛点单调下降
test("② oiSkew 从 -1→1，痛点单调下降（看多偏重→痛点下移）", () => {
  let prev = Infinity;
  for (const skew of [-1, -0.5, 0, 0.5, 1]) {
    const mp = maxPain({ spot: 100, oiSkew: skew, oiModel: "bell", oiSpread: 0.08 });
    assert.ok(mp.maxPain <= prev + 1e-6, `skew=${skew} 痛点=${mp.maxPain} 应单调下降`);
    prev = mp.maxPain;
  }
});

// ③ 偏重方向
test("③ 看多偏重→痛点<spot；看跌偏重→痛点>spot", () => {
  const call = maxPain({ spot: 100, oiSkew: 0.4, oiModel: "bell", oiSpread: 0.08 });
  const put = maxPain({ spot: 100, oiSkew: -0.4, oiModel: "bell", oiSpread: 0.08 });
  assert.ok(call.maxPain < 100, "看多偏重痛点应<100");
  assert.ok(put.maxPain > 100, "看跌偏重痛点应>100");
});

// ④ buildStrikes
test("④ buildStrikes 升序且在 spot×(1±pct) 内；spot≤0→空", () => {
  const strikes = buildStrikes(100, { pct: 0.1, step: 0.02 });
  assert.ok(strikes.length > 0);
  assert.ok(strikes[0] >= 90 && strikes[strikes.length - 1] <= 110, "在 [90,110] 内");
  for (let i = 1; i < strikes.length; i++) assert.ok(strikes[i] > strikes[i - 1], "升序");
  assert.deepEqual(buildStrikes(0), [], "spot≤0→空");
  assert.deepEqual(buildStrikes(-10), [], "负 spot→空");
});

// ⑤ oiProfile
test("⑤ oiProfile：bell 在 ATM 最重；uniform 全 1", () => {
  const strikes = buildStrikes(100, { pct: 0.1, step: 0.02 });
  const bell = oiProfile(strikes, 100, { model: "bell", spread: 0.1 });
  const atmIdx = strikes.indexOf(
    strikes.reduce((a, b) => (Math.abs(b - 100) < Math.abs(a - 100) ? b : a)),
  );
  assert.equal(Math.max(...bell), bell[atmIdx], "bell 在 ATM 最重");
  assert.ok(bell.every((w) => w > 0 && w <= 1.0001), "bell 权重 ∈(0,1]");
  const uni = oiProfile(strikes, 100, { model: "uniform" });
  assert.ok(uni.every((w) => w === 1), "uniform 全 1");
});

// ⑥ totalIntrinsic
test("⑥ totalIntrinsic：低价 put 主导、高价 call 主导、S=K→0；contractSize 非法回退 100", () => {
  const strikes = buildStrikes(100, { pct: 0.1, step: 0.02 });
  const oi = oiProfile(strikes, 100, { model: "uniform" });
  assert.ok(totalIntrinsic(10, strikes, oi, oi, 100) > 0, "低价 put 内在价值>0");
  assert.ok(totalIntrinsic(1000, strikes, oi, oi, 100) > 0, "高价 call 内在价值>0");
  assert.equal(totalIntrinsic(100, [100], [1], [1], 100), 0, "S=K→内在 0");
  // contractSize 非法(0)→回退 100
  const base = totalIntrinsic(110, [100], [1], [1], 100);
  assert.equal(totalIntrinsic(110, [100], [1], [1], 0), base, "contractSize=0 回退 100");
  assert.equal(totalIntrinsic(110, [100], [1], [1], -5), base, "负 contractSize 回退 100");
});

// ⑦ 非法 spot→valid:false，绝不抛
test("⑦ 非法 spot→valid:false；绝不抛", () => {
  assert.deepEqual(maxPain({ spot: 0 }), { valid: false, reason: "spot" });
  assert.deepEqual(maxPain({ spot: -5 }), { valid: false, reason: "spot" });
  assert.deepEqual(maxPain({}), { valid: false, reason: "spot" });
  assert.doesNotThrow(() => maxPain({ spot: NaN }));
});

// ⑧ 反空测：call/put 偏重痛点显著不同（证明模型非平凡）
test("⑧ 反空测：call/put 偏重痛点显著不同", () => {
  const call = maxPain({ spot: 100, oiSkew: 0.5, oiModel: "bell", oiSpread: 0.08 });
  const put = maxPain({ spot: 100, oiSkew: -0.5, oiModel: "bell", oiSpread: 0.08 });
  assert.ok(Math.abs(call.maxPain - put.maxPain) > 1, "call/put 痛点应显著不同");
});

// 预设全部合法
test("MAXPAIN_PRESETS 全部合法", () => {
  for (const p of Object.values(MAXPAIN_PRESETS)) {
    const r = maxPain(p);
    assert.ok(r.valid, `${p.id} 预设应有效`);
    assert.ok(r.maxPain > 0, `${p.id} 痛点>0`);
    assert.ok(r.strikes.length > 0, `${p.id} 应有 strike`);
  }
  // 方向校验：callHeavy 痛点<spot，putHeavy 痛点>spot
  const ch = maxPain(MAXPAIN_PRESETS.callHeavy);
  const ph = maxPain(MAXPAIN_PRESETS.putHeavy);
  assert.ok(ch.maxPain < MAXPAIN_PRESETS.callHeavy.spot, "callHeavy 痛点<spot");
  assert.ok(ph.maxPain > MAXPAIN_PRESETS.putHeavy.spot, "putHeavy 痛点>spot");
});
