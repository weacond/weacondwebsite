// tests/priceAlertsSchema.test.mjs — 价格告警 schema 契约守卫
//
// 背景：lib/alerts.js 是「价格告警」单一事实源——字段名 price、direction∈{above,below}、
// user_id 为字符串 email；pages/api/alerts.js 用 onConflict=(user_id,ticker,direction) upsert。
// 若 supabase/price_alerts.sql 与之不符（如旧版的 threshold/uuid/两列唯一），cron 读出的行将
// 缺 price 列、唯一键不匹配 → 告警在生产「静默永不触发」（CI 的 in-memory 测试捕获不到，因它们不跑真库）。
// 本测试直接读 SQL 文本，断言代码契约的不变量；schema 一旦漂移即失败。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.join(__dirname, "../supabase/price_alerts.sql"), "utf8");

// 取某张表的列定义块：create table [if not exists] <name> ( ... )，括号配平
// （跳过 gen_random_uuid() / check (...) / unique (...) 等嵌套括号，也容忍注释里的全角括号）。
function tableBlock(name) {
  const re = new RegExp("create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?" + name + "\\s*\\(", "i");
  const m = re.exec(sql);
  assert.ok(m, "应找到 " + name + " 的 create table 块");
  let i = m.index + m[0].length;
  let depth = 1;
  let buf = "";
  while (i < sql.length && depth > 0) {
    const c = sql[i];
    if (c === "(") {
      depth++;
      buf += c;
    } else if (c === ")") {
      depth--;
      if (depth === 0) break;
      buf += c;
    } else {
      buf += c;
    }
    i++;
  }
  return buf;
}

const alertsBlock = tableBlock("price_alerts");
const subsBlock = tableBlock("push_subscriptions");

test("price_alerts 用 price 列（非 threshold）——与 evaluateAlert/buildAlertPushPayload 读 alert.price 对齐", () => {
  assert.match(alertsBlock, /price\s+double precision/i, "price_alerts 须有 price double precision 列");
  // 旧 bug：列名 threshold 与代码 price 不匹配 → cron 读出的行无 price → 永不触发
  assert.doesNotMatch(alertsBlock, /\bthreshold\b/i, "price_alerts 不应再有 threshold 列（须改为 price）");
});

test("price_alerts 唯一键 = (user_id, ticker, direction)——与 upsert onConflict=(user_id,ticker,direction) 对齐", () => {
  assert.match(
    alertsBlock,
    /unique\s*\(\s*user_id\s*,\s*ticker\s*,\s*direction\s*\)/i,
    "唯一键须为三列 (user_id, ticker, direction)",
  );
});

test("user_id 为 text（非 uuid）——与代码契约（user_id 为字符串 email）对齐", () => {
  assert.match(alertsBlock, /user_id\s+text/i, "price_alerts.user_id 须为 text");
  assert.match(subsBlock, /user_id\s+text/i, "push_subscriptions.user_id 须为 text");
  assert.doesNotMatch(alertsBlock, /user_id\s+uuid/i, "price_alerts.user_id 不应为 uuid（email 非 uuid）");
});

test("direction 约束含 above/below——与 lib/alerts.js DIRECTIONS 对齐", () => {
  assert.match(alertsBlock, /check\s*\(\s*direction\s+in\s*\(\s*'above'/i, "direction 须含 above");
  assert.match(alertsBlock, /'below'/i, "direction 须含 below");
});

test("push_subscriptions 有 endpoint + keys（cron 取推送目标 + 加密密钥）", () => {
  assert.match(subsBlock, /endpoint\s+text/i, "须有 endpoint 列");
  assert.match(subsBlock, /keys\s+jsonb/i, "须有 keys jsonb 列");
});

test("两表均开启 RLS（anon 默认无访问；读写走 service_role，对齐 marketplace.sql）", () => {
  assert.match(sql, /alter table push_subscriptions enable row level security/i, "push_subscriptions 须 enable RLS");
  assert.match(sql, /alter table price_alerts enable row level security/i, "price_alerts 须 enable RLS");
});