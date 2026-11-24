// tests/newsAlertsSchema.test.mjs — 突发新闻告警 schema 契约守卫
//
// 背景：lib/newsAlerts.js / lib/newsDispatch.js / pages/api/news-alerts.js 是「突发新闻告警」单一事实源——
// 字段 keywords(jsonb) / signature(唯一键) / user_id(text email)。若 supabase/news_alerts.sql 与之不符
// （如 keywords 变 text、唯一键缺 signature、user_id 变 uuid），cron 读出的行将 schema 不匹配 →
// 告警在生产静默失效（CI 的 in-memory 测试捕获不到，因不跑真库）。本测试直接读 SQL 文本断言不变量。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.join(__dirname, "../supabase/news_alerts.sql"), "utf8");

// 取某张表的列定义块：create table [if not exists] <name> ( ... )，括号配平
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

const newsBlock = tableBlock("news_alerts");

test("news_alerts 用 keywords jsonb（关键词数组，非 text 单值）", () => {
  assert.match(newsBlock, /keywords\s+jsonb/i, "news_alerts 须有 keywords jsonb 列");
  assert.doesNotMatch(newsBlock, /keywords\s+text/i, "keywords 不应为 text（应为 jsonb 数组）");
});

test("news_alerts 唯一键 = (user_id, signature)——与 upsert onConflict=(user_id,signature) 对齐", () => {
  assert.match(
    newsBlock,
    /unique\s*\(\s*user_id\s*,\s*signature\s*\)/i,
    "唯一键须为 (user_id, signature)",
  );
});

test("user_id 为 text（非 uuid）——与代码契约（user_id 为字符串 email）对齐", () => {
  assert.match(newsBlock, /user_id\s+text/i, "news_alerts.user_id 须为 text");
  assert.doesNotMatch(newsBlock, /user_id\s+uuid/i, "news_alerts.user_id 不应为 uuid");
});

test("ticker 可空（仅关键词时无 ticker）——区别于 price_alerts 的 not null", () => {
  // 不应出现 "ticker text not null"（允许仅关键词的告警）
  assert.doesNotMatch(newsBlock, /ticker\s+text\s+not\s+null/i, "ticker 应可空（仅关键词告警无 ticker）");
});

test("severity 为可空 integer（Phase1 预留未启用）", () => {
  assert.match(newsBlock, /severity\s+integer/i, "severity 应为 integer 列");
  assert.doesNotMatch(newsBlock, /severity\s+integer\s+not\s+null/i, "severity 应可空（Phase1 不启用）");
});

test("last_fired 列存在（供 NEWS_COOLDOWN_MS 节流）", () => {
  assert.match(newsBlock, /last_fired\s+timestamptz/i, "news_alerts 须有 last_fired timestamptz 列");
});

test("news_alerts 开启 RLS（anon 默认无访问；读写走 service_role，对齐 marketplace.sql）", () => {
  assert.match(sql, /alter table news_alerts enable row level security/i, "news_alerts 须 enable RLS");
});