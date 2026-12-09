import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeSignalEntry,
  signalSpecFromEntry,
  fingerprintSignalEntry,
  verifySignalEntry,
  gradeSignal,
  summarizeSignalLedger,
  LEDGER_SIDES,
  RESOLVED_BY,
} from "../lib/signalLedger.js";
import { LEDGER_STATUS } from "../lib/publicLedger.js";

// 基准条目：CSP，entry 100 / stop 90（risk 10/股），置信度 70
const base = {
  symbol: "AAPL",
  side: "CSP",
  issuedAt: "2026-12-01",
  entryPrice: 100,
  stopPrice: 90,
  confidence: 70,
};
const mk = (over = {}) => normalizeSignalEntry({ ...base, ...over }).entry;

// ---------- normalizeSignalEntry ----------
test("normalize: 最小合法条目——缺省字段一律 null/false，绝不编造", () => {
  const r = normalizeSignalEntry({ symbol: " aapl ", side: "csp", issuedAt: "2026-12-01" });
  assert.equal(r.valid, true);
  assert.equal(r.entry.symbol, "AAPL", "symbol 应 trim+大写");
  assert.equal(r.entry.side, "CSP", "side 应归一大写");
  assert.equal(r.entry.entryPrice, null, "缺 entryPrice → null（不是 0）");
  assert.equal(r.entry.confidence, null);
  assert.equal(r.entry.horizonDays, null);
  assert.equal(r.entry.direction, "long", "方向缺省 → long");
  assert.equal(r.entry.demo, false, "demo 缺省 → false");
  assert.equal(r.entry.outcome, null);
  assert.equal(r.entry.dataSource, "unknown");
});

test("normalize: 坏形状一律 valid:false 且带 reason，永不抛", () => {
  for (const bad of [null, undefined, 42, "AAPL", [], {}, { symbol: "" }, { symbol: "  ", side: "CSP", issuedAt: "2026-12-01" }]) {
    const r = normalizeSignalEntry(bad);
    assert.equal(r.valid, false, `应拒绝 ${JSON.stringify(bad)}`);
    assert.equal(typeof r.reason, "string");
    assert.ok(r.reason.length > 0);
  }
});

test("normalize: side 白名单校验（大小写归一）", () => {
  for (const s of LEDGER_SIDES) {
    assert.equal(normalizeSignalEntry({ ...base, side: s.toLowerCase() }).valid, true, `${s} 小写应合法`);
  }
  assert.equal(normalizeSignalEntry({ ...base, side: "FOO" }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, side: undefined }).valid, false);
});

test("normalize: issuedAt 必须 ISO 日期", () => {
  assert.equal(normalizeSignalEntry({ ...base, issuedAt: "not-a-date" }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, issuedAt: "12/01/2026" }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, issuedAt: "2026-12-01T10:30:00Z" }).valid, true);
  assert.equal(normalizeSignalEntry({ ...base, issuedAt: 20261201 }).valid, false);
});

test("normalize: confidence 限 [0,100]，horizonDays 限正整数", () => {
  assert.equal(normalizeSignalEntry({ ...base, confidence: 101 }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, confidence: -1 }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, confidence: "abc" }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, confidence: 0 }).valid, true, "0 是合法置信度");
  assert.equal(normalizeSignalEntry({ ...base, confidence: 100 }).valid, true);
  assert.equal(normalizeSignalEntry({ ...base, horizonDays: 0 }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, horizonDays: -5 }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, horizonDays: 14.9 }).entry.horizonDays, 14, "向下取整");
});

test("normalize: fingerprint 形状校验（64 hex，trim+lower）", () => {
  const fp64 = "a".repeat(64);
  assert.equal(normalizeSignalEntry({ ...base, fingerprint: fp64.toUpperCase() }).entry.fingerprint, fp64);
  assert.equal(normalizeSignalEntry({ ...base, fingerprint: "xyz" }).valid, false);
  assert.equal(normalizeSignalEntry({ ...base, fingerprint: "" }).entry.fingerprint, null, "空串 → null（视作无指纹）");
  assert.equal(normalizeSignalEntry({ ...base, fingerprint: 123 }).valid, false);
});

test("normalize: outcome 归一——坏 resolvedBy → manual；坏 exitPrice → outcomeInvalid", () => {
  const ok = normalizeSignalEntry({ ...base, outcome: { exitPrice: 110, resolvedBy: "target" } });
  assert.equal(ok.entry.outcome.exitPrice, 110);
  assert.equal(ok.entry.outcome.resolvedBy, "target");
  assert.equal(ok.entry.outcomeInvalid, false);
  const badBy = normalizeSignalEntry({ ...base, outcome: { exitPrice: 110, resolvedBy: "随手写的" } });
  assert.equal(badBy.entry.outcome.resolvedBy, "manual", "垃圾 resolvedBy → manual（诚实缺省）");
  assert.ok(RESOLVED_BY.includes(badBy.entry.outcome.resolvedBy));
  const badExit = normalizeSignalEntry({ ...base, outcome: { exitPrice: -1 } });
  assert.equal(badExit.entry.outcome, null, "坏 exitPrice → 未结算");
  assert.equal(badExit.entry.outcomeInvalid, true, "但必须标记数据质量问题");
  const noOutcome = normalizeSignalEntry(base);
  assert.equal(noOutcome.entry.outcomeInvalid, false, "没有 outcome 不算数据质量问题");
});

test("normalize: demo 只认显式 true（字符串 \"true\" 不算）", () => {
  assert.equal(normalizeSignalEntry({ ...base, demo: true }).entry.demo, true);
  assert.equal(normalizeSignalEntry({ ...base, demo: "true" }).entry.demo, false);
  assert.equal(normalizeSignalEntry({ ...base, demo: 1 }).entry.demo, false);
});

test("normalize: 幂等——已归一条目再归一不丢信息（outcomeInvalid 等标记保留）", () => {
  const raw = { ...base, outcome: { exitPrice: "坏形状" }, demo: true, confidence: 55 };
  const once = normalizeSignalEntry(raw);
  const twice = normalizeSignalEntry(once.entry); // summarize 层会再归一
  assert.equal(twice.valid, true);
  assert.deepEqual(twice.entry, once.entry, "二次归一必须逐字段一致");
  assert.equal(twice.entry.outcomeInvalid, true, "数据质量标记不能因再归一而消失");
});

// ---------- 指纹 / 验证（复用 lib/backtest.js，单一事实源）----------
test("fingerprint: 确定性 + 64 hex；不同发行快照 → 不同指纹", () => {
  const fp1 = fingerprintSignalEntry(mk());
  const fp2 = fingerprintSignalEntry(mk());
  assert.match(fp1, /^[0-9a-f]{64}$/);
  assert.equal(fp1, fp2, "同快照必须同指纹");
  assert.notEqual(fp1, fingerprintSignalEntry(mk({ symbol: "MSFT" })));
  assert.notEqual(fp1, fingerprintSignalEntry(mk({ issuedAt: "2026-12-02" })));
  assert.equal(fingerprintSignalEntry(null), null, "无效条目 → null（不硬凑）");
  assert.equal(signalSpecFromEntry({}), null);
});

test("verify: 指纹完整 → verified；篡改发行字段 → mismatch", () => {
  const e = mk();
  e.fingerprint = fingerprintSignalEntry(e);
  assert.equal(verifySignalEntry(e).status, LEDGER_STATUS.VERIFIED);
  const tampered = { ...e, symbol: "TSLA" };
  const v = verifySignalEntry(tampered);
  assert.equal(v.status, LEDGER_STATUS.MISMATCH, "改 symbol 必须被发现");
  assert.equal(v.ok, false);
});

test("verify: 缺指纹/坏条目 → undetermined（诚实三态，不猜）", () => {
  assert.equal(verifySignalEntry(mk()).status, LEDGER_STATUS.UNDETERMINED);
  assert.equal(verifySignalEntry(null).status, LEDGER_STATUS.UNDETERMINED);
  assert.equal(verifySignalEntry({ symbol: "X" }).reason, "no_fingerprint");
});

test("fingerprint: 只覆盖发行快照——后补 outcome 不改变指纹", () => {
  const issued = mk();
  const fpAtIssuance = fingerprintSignalEntry(issued);
  const settled = { ...issued, outcome: { exitPrice: 110, resolvedBy: "target" } };
  assert.equal(fingerprintSignalEntry(settled), fpAtIssuance, "结算结果不参与指纹（发行记录不可变）");
  settled.fingerprint = fpAtIssuance;
  assert.equal(verifySignalEntry(settled).status, LEDGER_STATUS.VERIFIED, "结算后指纹仍可验证");
});

// ---------- gradeSignal ----------
test("grade: 无 outcome → open（诚实不变量 2：绝不计为胜/负）", () => {
  const g = gradeSignal(mk());
  assert.equal(g.status, "open");
  assert.equal(g.rMultiple, null);
  assert.equal(g.returnPct, null);
  assert.equal(g.resolvedBy, null);
});

test("grade: long 胜——entry 100/stop 90/exit 110 → won，R=+1，收益 +10%", () => {
  const e = mk({ outcome: { exitPrice: 110, resolvedBy: "target" } });
  const g = gradeSignal(e);
  assert.equal(g.status, "won");
  assert.equal(g.rMultiple, 1, "PnL 10 / risk 10 = 1R");
  assert.equal(g.returnPct, 10);
  assert.equal(g.resolvedBy, "target");
});

test("grade: short 胜——方向显式，跌了才赚", () => {
  const e = mk({ direction: "short", stopPrice: 110, outcome: { exitPrice: 90, resolvedBy: "target" } });
  const g = gradeSignal(e);
  assert.equal(g.status, "won", "short：exit 90 < entry 100 → 盈利");
  assert.equal(g.rMultiple, 1, "PnL 10 / risk |100−110| = 10 → 1R");
});

test("grade: 亏损诚实计入——entry 100/stop 90/exit 95 → lost，R=−0.5", () => {
  const e = mk({ outcome: { exitPrice: 95, resolvedBy: "stop" } });
  const g = gradeSignal(e);
  assert.equal(g.status, "lost");
  assert.equal(g.rMultiple, -0.5);
  assert.equal(g.returnPct, -5);
});

test("grade: 平局——exit == entry → even，R=0（不计为胜）", () => {
  const e = mk({ outcome: { exitPrice: 100, resolvedBy: "horizon" } });
  const g = gradeSignal(e);
  assert.equal(g.status, "even");
  assert.equal(g.rMultiple, 0);
  assert.equal(g.returnPct, 0);
});

test("grade: 无风险基准 → rMultiple=null 但收益率照报（诚实不变量 3：绝不编造 R）", () => {
  const noStop = mk({ stopPrice: null, outcome: { exitPrice: 110 } });
  const g1 = gradeSignal(noStop);
  assert.equal(g1.rMultiple, null, "缺 stop → 无风险基准，R 不存在");
  assert.equal(g1.returnPct, 10, "但收益率是事实，照报");
  const degenerate = mk({ stopPrice: 100, outcome: { exitPrice: 110 } });
  assert.equal(gradeSignal(degenerate).rMultiple, null, "stop==entry 是退化基准 → null");
});

test("grade: 有 outcome 但缺 entryPrice → unresolved（不猜）", () => {
  const e = mk({ entryPrice: null, outcome: { exitPrice: 110 } });
  const g = gradeSignal(e);
  assert.equal(g.status, "unresolved");
  assert.equal(g.reason, "no_entry_price");
  assert.equal(g.resolvedBy, "manual");
});

test("grade: resolvedBy 白名单透传；垃圾值 → manual", () => {
  for (const rb of RESOLVED_BY) {
    const g = gradeSignal(mk({ outcome: { exitPrice: 110, resolvedBy: rb } }));
    assert.equal(g.resolvedBy, rb);
  }
  const g = gradeSignal(mk({ outcome: { exitPrice: 110, resolvedBy: "我说了算" } }));
  assert.equal(g.resolvedBy, "manual");
});

test("grade: 坏输入永不抛", () => {
  assert.equal(gradeSignal(null).status, "unresolved");
  assert.equal(gradeSignal(null).reason, "entry_required");
  assert.equal(gradeSignal(undefined).status, "unresolved");
});

test("grade: 显式 outcome 参数优先于 entry.outcome", () => {
  const e = mk({ outcome: { exitPrice: 95 } }); // 账本里记着亏
  const g = gradeSignal(e, { exitPrice: 110, resolvedBy: "manual" }); // 显式覆盖
  assert.equal(g.status, "won");
});

// ---------- summarizeSignalLedger ----------
test("summarize: 空账本 → 全零诚实值，winRate null，永不崩", () => {
  const s1 = summarizeSignalLedger();
  const s2 = summarizeSignalLedger([]);
  const s3 = summarizeSignalLedger(null);
  for (const s of [s1, s2, s3]) {
    assert.equal(s.total, 0);
    assert.equal(s.winRate, null, "没有已结算条目 → 胜率是 null（不是 0）");
    assert.equal(s.cumulativeR, null);
    assert.equal(s.calibration.length, 5, "校准桶骨架永远在（QL 式透明）");
  }
});

test("summarize: 混合账本——2 胜 1 负 1 开放 → winRate 2/3，open 不计胜负", () => {
  const ledger = [
    mk({ id: "w1", outcome: { exitPrice: 110 } }),
    mk({ id: "w2", outcome: { exitPrice: 105 } }),
    mk({ id: "l1", outcome: { exitPrice: 95 } }),
    mk({ id: "o1" }), // 开放
  ];
  const s = summarizeSignalLedger(ledger);
  assert.equal(s.total, 4);
  assert.equal(s.counted, 4);
  assert.equal(s.closed, 3);
  assert.equal(s.wins, 2);
  assert.equal(s.losses, 1);
  assert.equal(s.open, 1);
  assert.equal(s.winRate, 2 / 3);
});

test("summarize: R 统计——累计/均值/最佳/最差（只含有风险基准的已结算条目）", () => {
  const ledger = [
    mk({ outcome: { exitPrice: 110 } }), // +1R（risk 10）
    mk({ outcome: { exitPrice: 95 } }), // −0.5R
    mk({ outcome: { exitPrice: 105 } }), // +0.5R
    mk({ stopPrice: null, outcome: { exitPrice: 110 } }), // 无基准 → 不进 R 统计
  ];
  const s = summarizeSignalLedger(ledger);
  assert.equal(s.cumulativeR, 1);
  assert.equal(s.avgR, 0.3333);
  assert.equal(s.bestR, 1);
  assert.equal(s.worstR, -0.5);
  assert.equal(s.closed, 4, "无基准条目仍计入结算面（wins）");
});

test("summarize: 最大回撤按发行时间序——乱序输入也先按 issuedAt 排（+2R,−3R,+1R → dd 3）", () => {
  const a = mk({ id: "a", issuedAt: "2026-12-01", stopPrice: 95, outcome: { exitPrice: 110 } }); // +2R
  const b = mk({ id: "b", issuedAt: "2026-12-02", stopPrice: 95, outcome: { exitPrice: 85 } }); // −3R
  const c = mk({ id: "c", issuedAt: "2026-12-03", stopPrice: 95, outcome: { exitPrice: 105 } }); // +1R
  const s = summarizeSignalLedger([b, c, a]); // 输入乱序
  // 时间序累计 R：2 → −1 → 0；峰 2、谷 −1 → 回撤 3
  assert.equal(s.maxDrawdownR, 3);
  assert.equal(s.cumulativeR, 0);
});

test("summarize: demo 隔离——默认剔除但 demoCount 上报；includeDemo 才计入（诚实不变量 1）", () => {
  const allDemo = [mk({ demo: true, outcome: { exitPrice: 110 } }), mk({ demo: true, outcome: { exitPrice: 95 } }), mk({ demo: true })];
  const s = summarizeSignalLedger(allDemo);
  assert.equal(s.counted, 0, "全 demo 账本 → 真实统计为空");
  assert.equal(s.demoCount, 3, "但 demo 数量永远上报");
  assert.equal(s.winRate, null);
  const s2 = summarizeSignalLedger(allDemo, { includeDemo: true });
  assert.equal(s2.counted, 3);
  assert.equal(s2.wins, 1);
  assert.equal(s2.losses, 1);
});

test("summarize: demo 与真实混合——默认只算真实；亏损永远在（诚实不变量 5：无剔除亏损开关）", () => {
  const ledger = [mk({ demo: true, outcome: { exitPrice: 110 } }), mk({ outcome: { exitPrice: 95 } })];
  const s = summarizeSignalLedger(ledger);
  assert.equal(s.wins, 0, "demo 的胜不算数");
  assert.equal(s.losses, 1, "真实的亏必须算数");
  assert.equal(s.winRate, 0);
  assert.deepEqual(s, summarizeSignalLedger(ledger, { includeDemo: false }), "显式 false == 默认（没有别的开关）");
  const s2 = summarizeSignalLedger(ledger, { includeDemo: true });
  assert.equal(s2.wins, 1);
});

test("summarize: 置信度校准——说 70 把握的桶实际胜率多少（QL 第一级验证）", () => {
  const ledger = [
    mk({ id: "c70", confidence: 70, outcome: { exitPrice: 110 } }), // 70 桶：胜
    mk({ id: "c100", confidence: 100, outcome: { exitPrice: 105 } }), // 100 → [80,100] 桶：胜
    mk({ id: "open70", confidence: 70 }), // 开放 → 不进校准
  ];
  const s = summarizeSignalLedger(ledger);
  const b70 = s.calibration.find((b) => b.bucket[0] === 60);
  assert.equal(b70.n, 1, "开放条目不进校准");
  assert.equal(b70.actualWinRate, 1);
  assert.equal(b70.promisedMid, 70);
  const b100 = s.calibration.find((b) => b.bucket[1] === 100);
  assert.equal(b100.n, 1);
  const bEmpty = s.calibration.find((b) => b.bucket[0] === 0);
  assert.equal(bEmpty.n, 0);
  assert.equal(bEmpty.actualWinRate, null, "无样本 → null（不装数据）");
});

test("summarize: 坏条目计数不崩；outcomeInvalid 可见；指纹三态计数", () => {
  const good = mk({ id: "g" });
  good.fingerprint = fingerprintSignalEntry(good);
  const ledger = [null, { symbol: "" }, 42, good, mk({ id: "bad-outcome", outcome: { exitPrice: "NaN" } })];
  const s = summarizeSignalLedger(ledger);
  assert.equal(s.total, 5);
  assert.equal(s.invalid, 3, "null/空symbol/数字 → invalid");
  assert.equal(s.counted, 2);
  assert.equal(s.outcomeInvalid, 1, "坏 outcome 数据质量可见");
  assert.equal(s.fingerprint.verified, 1);
  assert.equal(s.fingerprint.undetermined, 1);
  assert.equal(s.open, 2, "open + 坏outcome（视作未结算）都不计胜负");
});