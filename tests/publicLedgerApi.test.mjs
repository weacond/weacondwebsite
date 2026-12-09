// tests/publicLedgerApi.test.mjs — /api/public/ledger 公开账本端点契约（Phase C 数据面，波十七）
//
// 覆盖（无网络：__setTestUserClient 注入假 anon client；未配 env → 冷启动诚实降级路径）：
//   非 GET              → 405
//   未配 Supabase       → 200 dev:true 空账本 + genesis 链头 + undetermined（绝不谎称有数据）
//   正常读库            → 200 entries（归一 + grade）+ summary + chain.head 确定性
//                        （响应 head == 本地 buildChain 重算 head——链头可复现是防篡改叙事的地基）
//   坏行                → invalidRows 计数可见（不入链、不崩）
//   有锚点              → anchor 透出 + verification=verified（head 匹配）/ mismatch（head 不匹配）
//   无锚点              → verification=undetermined（无锚点绝不谎称 verified）
//   查询失败/抛异常     → 502 db_error（恒不 500、绝不泄漏内部细节）
import test from "node:test";
import assert from "node:assert/strict";
import handler from "../pages/api/public/ledger.js";
import { __setTestUserClient } from "../lib/supabase.js";
import { buildChain, verifyChain, CHAIN_GENESIS } from "../lib/ledgerChain.js";

const FP = "a".repeat(64);

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(k, v) {
      res.headers[k] = v;
      return res;
    },
    status(c) {
      res.statusCode = c;
      return res;
    },
    json(o) {
      res.body = o;
      return this;
    },
  };
  return res;
}
const uniqIp = () => "rl-publedger-" + Math.random().toString(36).slice(2);
function req(extra = {}) {
  return { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, ...extra };
}
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  delete process.env.PUBLIC_LEDGER_RATE_LIMIT_PER_MIN;
}

// 假 anon client：两表查询都走链式 thenable（ledger 返回 rows；anchors 返回 anchorRows）。
function fakeClient({ rows = [], anchorRows = [], ledgerError = null, throws = false } = {}) {
  return {
    from(table) {
      return {
        select() {
          const q = {
            order() { return q; },
            limit() {
              if (throws) return Promise.reject(new Error("boom"));
              return Promise.resolve(
                table === "ledger_chain_anchors"
                  ? { data: anchorRows, error: null }
                  : { data: rows, error: ledgerError }
              );
            },
          };
          return q;
        },
      };
    },
  };
}

const ROW = {
  id: "11111111-2222-3333-4444-555555555555",
  seq: 1,
  symbol: "SPY",
  side: "CSP",
  direction: "long",
  issued_at: "2026-12-01T00:00:00.000Z",
  strike: "500.00",
  expiry: "2026-12-19",
  entry_price: "2.50",
  target_price: "1.20",
  stop_price: "4.00",
  horizon_days: "18",
  confidence: "70",
  data_source: "manual",
  demo: false,
  note: "",
  fingerprint: FP,
  outcome: null,
  outcome_invalid: false,
};

test("public/ledger: 非 GET → 405", async () => {
  clearEnv();
  const res = makeRes();
  await handler({ ...req(), method: "POST" }, res);
  assert.equal(res.statusCode, 405);
});

test("public/ledger: 未配 Supabase → 200 dev:true 冷启动（genesis 链头 + undetermined + 零汇总）", async () => {
  clearEnv();
  const res = makeRes();
  await handler(req(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.dev, true);
  assert.equal(res.body.count, 0);
  assert.deepEqual(res.body.entries, []);
  assert.equal(res.body.chain.head, CHAIN_GENESIS, "空账本链头 = 创世哈希（确定性）");
  assert.equal(res.body.anchor, null);
  assert.equal(res.body.verification.status, "undetermined", "无锚点绝不谎称 verified");
  assert.equal(res.body.summary.total, 0);
});

test("public/ledger: 正常读库 → entries+grade+summary；响应链头 == 本地重算（确定性可复现）", async () => {
  clearEnv();
  __setTestUserClient(fakeClient({ rows: [ROW] }));
  try {
    const res = makeRes();
    await handler(req(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.count, 1);
    const e = res.body.entries[0];
    assert.equal(e.symbol, "SPY");
    assert.equal(e.side, "CSP");
    assert.equal(e.fingerprint, FP);
    assert.ok(e.grade && typeof e.grade.status === "string", "每条带 gradeSignal 评级");
    assert.equal(e.grade.status, "open", "无 outcome → open");
    assert.equal(res.body.summary.total, 1);
    // 链头确定性：响应 head 必须等于本地对同一份 entries 的 buildChain 重算
    const local = buildChain(res.body.entries);
    assert.equal(res.body.chain.head, local.head, "响应链头与本地重算一致（防篡改地基）");
    assert.match(res.body.chain.head, /^[0-9a-f]{64}$/);
    assert.equal(res.body.invalidRows, 0);
  } finally {
    __setTestUserClient(null);
  }
});

test("public/ledger: 坏行 → invalidRows 计数可见（不入链、不崩）", async () => {
  clearEnv();
  const badRow = { ...ROW, id: "22222222-3333-4444-5555-666666666666", seq: 2, symbol: "" };
  __setTestUserClient(fakeClient({ rows: [ROW, badRow] }));
  try {
    const res = makeRes();
    await handler(req(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.count, 1);
    assert.equal(res.body.invalidRows, 1);
  } finally {
    __setTestUserClient(null);
  }
});

test("public/ledger: 有锚点且 head 匹配 → verified；不匹配 → mismatch", async () => {
  clearEnv();
  // 两步：先无锚点读一次拿响应链头（归一 entries 的 buildChain——不能用原始 DB 行算，
  // 归一口径才是链的输入），再以该 head 作锚点重发。
  try {
    __setTestUserClient(fakeClient({ rows: [ROW], anchorRows: [] }));
    let warm = makeRes();
    await handler(req(), warm);
    const goodHead = warm.body.chain.head;

    __setTestUserClient(
      fakeClient({ rows: [ROW], anchorRows: [{ head: goodHead, channel: "manual", anchor_ref: "https://x", anchored_at: "2026-12-10T00:00:00Z" }] })
    );
    let res = makeRes();
    await handler(req(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.verification.status, "verified");
    assert.equal(res.body.anchor.channel, "manual");
    assert.equal(res.body.anchor.anchorRef, "https://x");

    __setTestUserClient(
      fakeClient({ rows: [ROW], anchorRows: [{ head: "b".repeat(64), channel: "git", anchor_ref: null, anchored_at: "2026-12-10T00:00:00Z" }] })
    );
    res = makeRes();
    await handler(req(), res);
    assert.equal(res.body.verification.status, "mismatch", "锚点不匹配必须如实报 mismatch");
  } finally {
    __setTestUserClient(null);
  }
});

test("public/ledger: 无锚点 → undetermined（诚实，不谎称 verified）", async () => {
  clearEnv();
  __setTestUserClient(fakeClient({ rows: [ROW], anchorRows: [] }));
  try {
    const res = makeRes();
    await handler(req(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.anchor, null);
    assert.equal(res.body.verification.status, "undetermined");
  } finally {
    __setTestUserClient(null);
  }
});

test("public/ledger: 查询 error → 502 db_error；抛异常 → 502（恒不 500、不泄漏细节）", async () => {
  clearEnv();
  __setTestUserClient(fakeClient({ ledgerError: { message: "secret detail" } }));
  try {
    const res = makeRes();
    await handler(req(), res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.error, "db_error");
    assert.equal(JSON.stringify(res.body).includes("secret detail"), false, "内部错误细节绝不外泄");
  } finally {
    __setTestUserClient(null);
  }
  __setTestUserClient(fakeClient({ throws: true }));
  try {
    const res = makeRes();
    await handler(req(), res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.error, "db_error");
  } finally {
    __setTestUserClient(null);
  }
});

test("public/ledger: 本地重验与响应一致（页面独立重验路径同款）", async () => {
  clearEnv();
  try {
    // 两步取响应链头（归一 entries 口径），再注入该锚点验证本地重验一致性。
    __setTestUserClient(fakeClient({ rows: [ROW], anchorRows: [] }));
    let warm = makeRes();
    await handler(req(), warm);
    const head = warm.body.chain.head;

    __setTestUserClient(fakeClient({ rows: [ROW], anchorRows: [{ head, channel: "manual", anchor_ref: null, anchored_at: "2026-12-10T00:00:00Z" }] }));
    const res = makeRes();
    await handler(req(), res);
    // 页面路径：不信 API 的 verification，用 entries + anchor.head 本地 verifyChain
    const local = verifyChain(res.body.entries, res.body.anchor.head);
    assert.equal(local.status, res.body.verification.status, "本地重验三态与响应一致");
    assert.equal(local.status, "verified");
    assert.equal(local.ok, true);
  } finally {
    __setTestUserClient(null);
  }
});