// tests/privacyConsole.test.mjs — 数据主体请求（DSR）审核台纯核心契约
//
// 覆盖：
//   lib/privacyConsole.js：normalizeDsrStatus / isDsrStatus / allowedDsrTransitions /
//     transitionDsr（状态机 fail-closed）/ maskEmail / listDsrRequests（映射 + 过滤 + 脱敏 + 排序）
//   不变量：状态机单向、resolved 终态、非法转移绝不静默改状态、email 默认脱敏。
import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeDsrStatus,
  isDsrStatus,
  allowedDsrTransitions,
  transitionDsr,
  maskEmail,
  listDsrRequests,
  DSR_STATUSES,
  DSR_TYPES,
  privacyConsoleText,
} from "../lib/privacyConsole.js";

// ── normalizeDsrStatus / isDsrStatus（fail-closed）──
test("normalizeDsrStatus：合法归一（大小写/空白不敏感）", () => {
  assert.equal(normalizeDsrStatus("  RESOLVED "), "resolved");
  assert.equal(normalizeDsrStatus("in_progress"), "in_progress");
  assert.equal(normalizeDsrStatus("open"), "open");
});
test("normalizeDsrStatus：非字符串/空/未知 → null（绝不猜测）", () => {
  assert.equal(normalizeDsrStatus(""), null);
  assert.equal(normalizeDsrStatus(null), null);
  assert.equal(normalizeDsrStatus(undefined), null);
  assert.equal(normalizeDsrStatus("closed"), null); // 非枚举
  assert.equal(normalizeDsrStatus(42), null);
});
test("isDsrStatus：仅合法枚举 → true", () => {
  for (const s of DSR_STATUSES) assert.equal(isDsrStatus(s), true);
  assert.equal(isDsrStatus("bogus"), false);
  assert.equal(isDsrStatus(""), false);
});

// ── 状态机（单向、resolved 终态、fail-closed）──
test("allowedDsrTransitions：open→{in_progress,resolved}；in_progress→{resolved}；resolved→{}", () => {
  assert.deepEqual(allowedDsrTransitions("open").sort(), ["in_progress", "resolved"]);
  assert.deepEqual(allowedDsrTransitions("in_progress"), ["resolved"]);
  assert.deepEqual(allowedDsrTransitions("resolved"), []);
});
test("allowedDsrTransitions：未知状态回退 open 的出边（绝不抛）", () => {
  assert.deepEqual(allowedDsrTransitions("bogus"), allowedDsrTransitions("open"));
});
test("transitionDsr：open→in_progress 合法", () => {
  const r = transitionDsr("open", "in_progress");
  assert.equal(r.ok, true);
  assert.equal(r.from, "open");
  assert.equal(r.to, "in_progress");
});
test("transitionDsr：resolved 为终态，任何出边都非法（不可回潮）", () => {
  assert.equal(transitionDsr("resolved", "open").ok, false);
  assert.equal(transitionDsr("resolved", "in_progress").ok, false);
});
test("transitionDsr：跳级/自环/未知目标 → 非法（fail-closed）", () => {
  assert.equal(transitionDsr("open", "open").ok, false); // 自环
  assert.equal(transitionDsr("resolved", "in_progress").ok, false);
  assert.equal(transitionDsr("in_progress", "open").ok, false); // 回潮
  assert.equal(transitionDsr("open", "bogus").ok, false); // 非法目标
});

// ── maskEmail（脱敏本地部分，保留域名）──
test("maskEmail：保留首字符 + 域名，遮蔽中间", () => {
  assert.equal(maskEmail("alice@x.com"), "a***@x.com");
  assert.equal(maskEmail("bob.smith@example.co.uk"), "b***@example.co.uk");
});
test("maskEmail：空/无 @/null → 安全（不抛）", () => {
  assert.equal(maskEmail(""), "");
  assert.equal(maskEmail(null), "");
  assert.equal(maskEmail("no-at-sign"), "*"); // 无 @ 只留首字符
  assert.equal(maskEmail("a@x"), "a***@x"); // 单字符本地
});

// ── listDsrRequests（映射 + 过滤 + 脱敏 + 排序 + 归一）──
test("listDsrRequests：默认脱敏 email + createdAt 倒序 + status 默认 open", () => {
  const rows = [
    { id: "r1", type: "access", email: "alice@x.com", status: "open", created_at: "2026-01-02", source: "api" },
    { id: "r2", type: "delete", email: "bob@y.com", status: "open", created_at: "2026-01-03" },
    { id: "r3", type: "export", email: "carol@z.com", status: "resolved", created_at: "2026-01-05" },
  ];
  const v = listDsrRequests(rows);
  assert.equal(v.ok, true);
  assert.equal(v.total, 3);
  // 默认 status=open → 仅 2 条 open（r1,r2），r3(resolved) 被滤掉
  assert.equal(v.items.length, 2);
  assert.deepEqual(v.items.map((i) => i.id), ["r2", "r1"]); // 倒序（r2 01-03 在 r1 01-02 前）
  assert.equal(v.items[0].email, "b***@y.com"); // 默认脱敏
  assert.equal(v.masked, true);
});
test("listDsrRequests：?mask=false 回完整 email；status='all' 不过滤", () => {
  const rows = [
    { id: "r1", type: "access", email: "alice@x.com", status: "open" },
    { id: "r3", type: "export", email: "carol@z.com", status: "resolved" },
  ];
  const v = listDsrRequests(rows, { status: "all", mask: false });
  assert.equal(v.items.length, 2);
  assert.equal(v.items.find((i) => i.id === "r1").email, "alice@x.com"); // 完整
  assert.equal(v.masked, false);
});
test("listDsrRequests：异常行 status 归一为 open；type 过滤；limit 截断", () => {
  const rows = [
    { id: "r1", type: "delete", email: "a@x.com", status: "weird" }, // 异常状态 → open
    { id: "r2", type: "access", email: "b@y.com", status: "open" },
    { id: "r3", type: "delete", email: "c@z.com", status: "open" },
    { bad: "not-a-row" }, // 非对象被忽略
  ];
  const v = listDsrRequests(rows, { type: "delete", limit: 1 });
  assert.equal(v.total, 4);
  // type=delete 过滤 → r1(status→open) + r3；limit 1 → 截断 1 条
  assert.equal(v.items.length, 1);
  assert.equal(v.items[0].type, "delete");
  assert.equal(v.items[0].status, "open"); // 异常状态归一
});
test("listDsrRequests：空/非数组输入 → 空视图不抛", () => {
  assert.deepEqual(listDsrRequests(null).items, []);
  assert.deepEqual(listDsrRequests("nope").items, []);
  assert.equal(listDsrRequests([]).total, 0);
});

// ── i18n ──
test("privacyConsoleText：en 已知 / 未知回退 zh", () => {
  assert.equal(privacyConsoleText("en").title, "Data Subject Requests (DSR)");
  assert.equal(privacyConsoleText("fr").title, "数据主体请求（DSR）"); // 未知 → zh
  assert.equal(privacyConsoleText().title, "数据主体请求（DSR）"); // 缺省 → zh
});
test("DSR_TYPES 与 lib/privacyRequest 一致（re-export 防漂移）", () => {
  assert.deepEqual(DSR_TYPES, ["access", "correct", "delete", "export", "withdraw"]);
});