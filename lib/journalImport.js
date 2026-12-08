// lib/journalImport.js — 行为交易日志「导入 / 归一层」(trade-journal import & normalizer)
//
// 为什么需要它（承接 lib/tradeJournal.js 的市场驱动结论）：
//   tradeJournal 能确定性体检「已结算的交易日记」，但它吃的是「规范化后的交易对象」。
//   现实里用户手里是券商 / 平台导出的 CSV / JSON（MetaTrader / TradingView / cTrader /
//   券商对账单…），列名千差万别（P&L / 盈亏 / Profit；Entry Time / 开仓时间 / Open Time；
//   Side / 方向 / 多空…），还夹着货币符号、千分位逗号、多种日期格式。本模块把这堆脏数据
//   确定性、可解释地「解析 + 列名归一 + 时间/数值/方向规范化」成 tradeJournal 直接消费的形态，
//   并产出双语「解析质量告警」（与 tradeJournal/strategyAuditor 的 flag 完全同构），
//   让「为什么这笔没进时间窗口检测 / 哪列被忽略」可审计、可解释。
//
// 设计：纯函数、确定性、零依赖、可注入（dateFormat / delimiter / thresholds / canonical 映射可覆盖）；
//   优雅降级（空 / 非数组 / 坏 JSON / 坏日期 / 坏数字 → 不抛、不 NaN，逐行记告警、其余照常）；
//   隐私（只在本地解析、绝不联网、绝不外传，与 lib/ai.js 本地路径一致）；SSR / Edge 安全。
//   非投资建议：仅做数据清洗 + 喂给 tradeJournal 的行为体检，不给买卖 / 择时建议。
//
// 输出契约：trades[] 即 tradeJournal.normalizeTrade 期望的「原始形态」
//   { id, side, entryTime(ms), exitTime(ms), pnl, pnlPct, accountBefore, size, tags, plan:{stop,target,riskPct} }
//   故 runJournal(importJournal(raw).trades) 可直接链式使用；auditJournal 提供一步到位。
//
// 解耦：解析层（本文件）不依赖 tradeJournal；仅 auditJournal 便捷函数 import 之，且为纯 ESM 静态导入（无副作用）。
//
// 已知局限（v1）：默认数字格式「美式」（千分位逗号）；欧式小数逗号（"1234,56"）已支持，需 opts.locale="eu"/"de"
//   （见 parseNumber）；欧式「点千分 1.234→1234」刻意不做以免误伤 1.5→15；单日时区以本地/UTC 视日期串而定
//   （相对间隔不受影响，仅跨日桶偶发偏移）。

// 便捷函数 auditJournal 复用 tradeJournal（纯 ESM 静态导入、无副作用；解析层其余零依赖）。
import { runJournal } from "./tradeJournal.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1) 列名别名表（canonical field → 真实世界列名小写集合）+ flag 工厂 + 数值/标签清洗
// ─────────────────────────────────────────────────────────────────────────────

// canonical 字段 → 别名（已 lower+trim+压空白）。detectColumns 据此把任意表头映射到 canonical。
// 覆盖中英文 / 主流平台常见写法；新增平台只需扩此表（不改逻辑）。
export const ALIAS = {
  // 基础别名（通用/中英文）+ 真实券商/平台导出列名变体（MetaTrader 4/5、Interactive Brokers、
  // OANDA、cTrader、TradingView、加密交易所）。新增平台只需往对应字段追加，不改逻辑。
  id: [
    "id", "ticket", "ticket id", "order id", "trade id", "tradeid", "order", "序号", "编号",
    "exec id", "execid", "conid", "position id", "positionid", "deal id", "deal number", "trade number", "trade #", "order #",
  ],
  symbol: [
    "symbol", "pair", "instrument", "ticker", "market", "asset", "code", "name", "品种", "代码", "标的", "交易对",
    "instrument name", "symbol name", "pair name", "currency pair", "symbol code", "asset name", "币种", "交易品种",
  ],
  side: [
    "side", "direction", "type", "action", "trade type", "position", "order type", "买卖", "方向", "多空", "类型",
    "order action", "trade side", "position side", "side of trade", "trade direction", "deal type", "order direction", "交易方向",
  ],
  entryTime: [
    "entry time", "entrytime", "entry date", "entrydate", "open time", "opentime", "opened", "time", "date",
    "entry", "entry datetime", "open datetime", "入场时间", "开仓时间", "开仓日期", "下单时间", "建仓时间", "开仓",
    "open date", "entry timestamp", "time of open", "order time", "下单日期", "成交时间",
  ],
  exitTime: [
    "exit time", "exittime", "exit date", "exitdate", "close time", "closetime", "closed", "close datetime",
    "close date", "exit datetime", "平仓时间", "平仓日期", "出仓时间", "结单时间", "平仓",
    "exit timestamp", "time of close", "close timestamp", "成交日期",
  ],
  pnl: [
    "pnl", "p&l", "pl", "profit", "profit/loss", "profit_loss", "profit & loss", "realized pnl", "realized_pnl",
    "net pnl", "net_pnl", "net profit", "gross profit", "pnl amount", "盈亏", "盈亏金额", "净利润", "净盈亏",
    "net gain", "gross gain", "realized pl", "realized p&l", "realized p/l", "p/l", "gain", "realized gain",
  ],
  pnlPct: [
    "pnl pct", "pnl%", "pnl_pct", "return", "return %", "roi", "roi%", "r%", "profit %", "profit_pct",
    "盈亏百分比", "收益率", "回报率", "收益率%",
    "ror", "return percentage", "pl %", "profit percentage", "pnl percent", "r multiple",
  ],
  accountBefore: [
    "account before", "balance before", "pre trade balance", "pre_trade_balance", "account_balance_before",
    "账户余额", "交易前余额", "余额",
    "balance", "equity", "starting balance", "account equity", "pre-trade balance", "account balance", "权益", "期初余额",
  ],
  size: [
    "size", "qty", "quantity", "lots", "contracts", "volume", "amount", "shares", "units", "数量", "手数", "股数", "张数", "仓位",
    "vol", "contract size", "position size", "lot size", "contract qty", "position qty", "lot",
  ],
  stop: ["stop", "stop loss", "sl", "stoploss", "stop_loss", "止损", "止损价", "sl price", "stoploss price", "stop loss price", "stop price"],
  target: ["take profit", "tp", "target", "take_profit", "止盈", "止盈价", "目标价", "tp price", "takeprofit", "take profit price", "limit price"],
  riskPct: ["risk", "risk pct", "risk%", "risk_pct", "risk percent", "风险", "风险度", "风险%", "risk amount", "risk per trade", "risk $", "risk dollar"],
  tags: [
    "tags", "tag", "note", "notes", "comment", "comments", "label", "labels", "reason", "strategy", "标签", "备注", "策略", "原因",
    "description", "memo", "remarks", "commentary", "rationale", "setup", "理由", "说明",
  ],
};

// 方向归一：明确词 → long/short；无法判定 → null（调用方记 ambiguous_side）。
const SIDE_LONG = ["long", "buy", "long position", "bull", "bullish", "多", "多头", "买入", "买", "l", "b"];
const SIDE_SHORT = ["short", "sell", "short position", "bear", "bearish", "空", "空头", "卖出", "卖", "s"];

// 告警形态与 tradeJournal/strategyAuditor 完全一致：{ level, code, zh, en, detail }。
// 导入层只用 info/warn/bad + 一个 good（clean_import）；detail 为可机读补充（可选）。
function flag(level, code, zh, en, detail = null) {
  return { level, code, zh, en, detail };
}

// 数值清洗：剥货币符号/千分位/空格，会计负数 (1,234.50)→-1234.50，尾 % 去掉留数值；
//   非数/空 → null（绝不抛、绝不 NaN）。locale 默认 "us"：千分位逗号，单逗号 3 位尾→千分位、否则小数；
//   locale "eu"/"de"（欧/德式）：逗号=小数、点=千分位——单逗号按小数（1,234→1.234 / 12,5→12.5），
//   点+逗号并存时「最后出现者」为小数（1.234,56→1234.56；1,234.5→1234.5）；仅点时按小数（1.5→1.5，
//   欧式「点千分 1.234→1234」为已知局限，刻意不做以免误伤 1.5→15）。US 分支与原实现逐字一致（零回归）。
export function parseNumber(v, locale = "us") {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  if (!s) return null;
  let neg = false;
  const paren = s.match(/^\((.*)\)$/);
  if (paren) {
    neg = true;
    s = paren[1];
  }
  s = s.replace(/[¥$€£\s]/g, "");
  if (s.endsWith("%")) s = s.slice(0, -1);
  if (s === "" || s === "+" || s === "-") return null;
  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  const commaCount = (s.match(/,/g) || []).length;
  const isEu = String(locale).toLowerCase() === "eu" || /^de/i.test(String(locale));
  if (isEu) {
    // 欧/德式：逗号=小数、点=千分位。
    if (hasDot && hasComma) {
      if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
        s = s.replace(/\./g, "").replace(/,/g, "."); // 逗号在小数位：去点、逗号转小数点（1.234,56→1234.56）
      } else {
        s = s.replace(/,/g, ""); // 点在小数位：逗号是千分位，去之（1,234.5→1234.5）
      }
    } else if (hasComma) {
      s = commaCount === 1 ? s.replace(",", ".") : s.replace(/,/g, ""); // 单逗号=小数；多逗号(罕见)按千分位
    }
    // 仅点 → 原样按小数（欧式点千分为已知局限，避免 1.5→15 误伤）
  } else {
    // 默认 US：千分位逗号（与原实现逐字一致，零回归）
    if (commaCount > 0) {
      if (hasDot) {
        s = s.replace(/,/g, ""); // 同时有 . 与 , → 逗号必为千分位
      } else if (commaCount > 1) {
        s = s.replace(/,/g, ""); // 多逗号 → 千分位（如 1,000,000）
      } else {
        const tail = s.split(",")[1] || "";
        s = tail.length === 3 ? s.replace(",", "") : s.replace(",", "."); // 单逗号：3 位尾=千分位，否则小数
      }
    }
  }
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

// 标签归一：数组 → 逐项 String+去空；串 → 按 , ; / 、 切；其余 → []。
export function parseTags(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (v == null || v === "") return [];
  return String(v)
    .split(/[,;/、|]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2) 时间 / 方向 / 列名 归一
// ─────────────────────────────────────────────────────────────────────────────

// epoch 量纲判定：≥1e12 视为 ms；≥1e8 视为 seconds（×1000，覆盖 1973+ 的交易）；极小值原样。
function toMsEpoch(n) {
  if (!Number.isFinite(n)) return null;
  if (n >= 1e12) return n;
  if (n >= 1e8) return n * 1000;
  return n;
}

// 多格式日期 → ms（null 表示无法解析，调用方记 unparseable_date）。
// 支持：epoch 数(ms/s) / ISO 8601(带 Z/UTC) / "YYYY-MM-DD[HH:mm]" / "MM/DD/YYYY[ HH:mm]" / "DD/MM/YYYY"。
// slash 歧义：首/中段 >12 者判为日；否则按 opts.dateFormat（默认 "mdy"，多数零售平台 TradingView/MT 用 MM/DD）。
export function parseDate(v, opts = {}) {
  const fmt = opts.dateFormat === "dmy" ? "dmy" : "mdy";
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? toMsEpoch(v) : null;
  const s = String(v).trim();
  if (!s) return null;
  if (/^-?\d+$/.test(s)) return toMsEpoch(Number(s)); // 纯整数 → epoch
  // 1) ISO / 点/斜线 连接：YYYY-MM-DD[ T]HH:mm[:ss][Z/UTC]
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:Z|UTC)?$/);
  if (m) {
    const tz = /Z|UTC$/.test(s) ? "Z" : null;
    return makeDate(m[1], m[2], m[3], m[4], m[5], m[6], tz);
  }
  // 2) slash 格式 a/b/[YYYY|yy][ HH:mm[:ss]]
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    let Y = m[3];
    Y = Y.length === 2 ? String(2000 + Number(Y)) : Y;
    let M, D;
    if (Number(m[1]) > 12) {
      M = m[2];
      D = m[1];
    } else if (Number(m[2]) > 12) {
      M = m[1];
      D = m[2];
    } else if (fmt === "dmy") {
      M = m[2];
      D = m[1];
    } else {
      M = m[1];
      D = m[2];
    }
    return makeDate(Y, M, D, m[4], m[5], m[6], null);
  }
  // 3) 兜底 Date.parse（带 Z 的 ISO 等）
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

// 造 ms：非法月/日 → null；带 Z/UTC 走 UTC，否则本地（同 tz 内相对间隔一致）。
function makeDate(Y, M, D, hh, mm, ss, tz) {
  const y = Number(Y),
    mo = Number(M),
    d = Number(D);
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const H = Number(hh || 0),
    Mi = Number(mm || 0),
    S = Number(ss || 0);
  if (tz) return Date.UTC(y, mo - 1, d, H, Mi, S);
  return new Date(y, mo - 1, d, H, Mi, S).getTime();
}

// 方向归一（见 SIDE_LONG/SIDE_SHORT）；无法判定 → null。
export function normalizeSide(v) {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase();
  if (!s) return null;
  if (SIDE_LONG.includes(s)) return "long";
  if (SIDE_SHORT.includes(s)) return "short";
  return null;
}

// 表头 → canonical 字段（lower+trim+压空白后查 ALIAS；未识别 → null）。
export function canonOf(header) {
  if (header == null) return null;
  const key = String(header)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  for (const field of Object.keys(ALIAS)) {
    if (ALIAS[field].includes(key)) return field;
  }
  return null;
}

// 由表头数组建 { canonical → 实际表头 } 映射 + 未识别列清单（每个记一次）；
//   首个命中者胜（同 canonical 多列取第一）；未识别列汇总为 1 条 unknown_column info 告警。
export function buildColMap(headers, _opts = {}) {
  const map = {};
  const unknown = [];
  const seenUnknown = new Set();
  for (const h of headers || []) {
    const c = canonOf(h);
    if (c == null) {
      const raw = h != null ? String(h).trim() : "";
      if (raw !== "" && !seenUnknown.has(raw)) {
        seenUnknown.add(raw);
        unknown.push(raw);
      }
      continue;
    }
    if (map[c] == null) map[c] = h;
  }
  const warnings = [];
  if (unknown.length > 0) {
    warnings.push(
      flag(
        "info",
        "unknown_column",
        `忽略 ${unknown.length} 个未识别列：${unknown.slice(0, 8).join("、")}${unknown.length > 8 ? "…" : ""}`,
        `Ignored ${unknown.length} unrecognized column(s): ${unknown.slice(0, 8).join(", ")}`,
        { ignored: unknown },
      ),
    );
  }
  return { map, unknown, warnings };
}
// ─────────────────────────────────────────────────────────────────────────────
// 3) 文本解析：CSV（带引号状态机 + 分隔符自动探测）/ JSON（数组或含 trades/data… 的对象）
// ─────────────────────────────────────────────────────────────────────────────

// 自动探测分隔符：取首个非空行，在 , ; \t 中取出现最多者；默认逗号。
function detectDelimiter(text) {
  const first = String(text).split(/\r?\n/).find((l) => l.trim() !== "") || "";
  const counts = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of first) if (counts[ch] != null) counts[ch]++;
  let best = ",";
  let bestN = counts[","];
  for (const d of [";", "\t"]) if (counts[d] > bestN) (bestN = counts[d]), (best = d);
  return best;
}

// 带引号 CSV 状态机：处理引号内逗号/换行、"" 转义、CRLF；首行为表头，余为对象行。
export function parseCSV(text, opts = {}) {
  const src = String(text == null ? "" : text);
  let delim = opts.delimiter;
  if (delim == null || delim === "") delim = detectDelimiter(src);
  const warnings = [];
  const records = [];
  let field = "";
  let inQuotes = false;
  let row = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === delim) {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (ch === "\n") {
      row.push(field);
      records.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }
    if (ch === "\r") {
      if (src[i + 1] === "\n") i++;
      row.push(field);
      records.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }
    field += ch;
    i++;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }
  // 丢弃全空记录
  const nonEmpty = records.filter((r) => r.length > 1 || (r.length === 1 && r[0].trim() !== ""));
  if (nonEmpty.length === 0) {
    return {
      ok: false,
      source: "csv",
      headers: [],
      rows: [],
      warnings: [flag("bad", "empty_file", "CSV 无有效数据行", "No valid rows in CSV", null)],
    };
  }
  const headers = nonEmpty[0].map((h) => h.trim());
  const dataRows = nonEmpty.slice(1);
  const rows = dataRows.map((cells) => {
    const obj = {};
    headers.forEach((h, hi) => {
      obj[h] = cells[hi];
    });
    return obj;
  });
  return { ok: true, source: "csv", headers, rows, warnings };
}

// JSON：字符串 → 解析（失败 → invalid_json bad）；数组直接用；对象取 trades/data/… 子数组；
//   仍无数组则视作单条交易对象。表头 = 各行键的有序并集。
export function parseJSON(raw, _opts = {}) {
  let obj = raw;
  if (typeof raw === "string") {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return {
        ok: false,
        source: "json",
        headers: [],
        rows: [],
        warnings: [flag("bad", "invalid_json", `JSON 解析失败：${e && e.message ? e.message : e}`, `Invalid JSON: ${e && e.message ? e.message : e}`, null)],
      };
    }
    obj = parsed;
  }
  let arr = null;
  if (Array.isArray(obj)) {
    arr = obj;
  } else if (obj && typeof obj === "object") {
    for (const key of ["trades", "data", "entries", "rows", "journal", "items"]) {
      if (Array.isArray(obj[key])) {
        arr = obj[key];
        break;
      }
    }
    if (arr == null) arr = [obj]; // 单个交易对象 → 一行
  }
  if (arr == null) {
    return {
      ok: false,
      source: "json",
      headers: [],
      rows: [],
      warnings: [flag("bad", "no_rows", "未找到交易数组", "No trade array found in JSON", null)],
    };
  }
  const rows = arr.filter((x) => x && typeof x === "object");
  if (rows.length === 0) {
    return {
      ok: false,
      source: "json",
      headers: [],
      rows: [],
      warnings: [flag("bad", "empty_file", "JSON 中无有效交易行", "No valid trades in JSON", null)],
    };
  }
  const headers = [];
  const seen = new Set();
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!seen.has(k)) {
        seen.add(k);
        headers.push(k);
      }
    }
  }
  return { ok: true, source: "json", headers, rows, warnings: [] };
}

// 形态探测：opts.format 强制优先；数组/对象 → json；串以 [ / { 开头 → json；否则 csv。
export function detectFormat(raw, opts = {}) {
  if (opts.format === "csv" || opts.format === "json") return opts.format;
  if (Array.isArray(raw) || (raw && typeof raw === "object")) return "json";
  const s = String(raw == null ? "" : raw).trimStart();
  if (s.startsWith("[") || s.startsWith("{")) return "json";
  return "csv";
}
// ─────────────────────────────────────────────────────────────────────────────
// 4) 行归一 + 顶层编排 + 便捷链式
// ─────────────────────────────────────────────────────────────────────────────

// 单行（键为原始表头）→ trade（tradeJournal 原始形态）+ 逐行告警。
// 缺字段 → 该字段 null/0，绝不抛；空行（无任何可用信息）→ keep:false，调用方计入 skipped。
export function normalizeRow(row, colMap, ctx = {}) {
  const warnings = [];
  const rowNo = ctx.rowNo || 0;
  const opts = ctx.opts || {};
  const loc = String(opts.locale || "us").toLowerCase();
  const get = (field) => {
    const h = colMap && colMap.map ? colMap.map[field] : undefined;
    return h != null && row ? row[h] : undefined;
  };

  const idRaw = get("id");
  const symRaw = get("symbol");
  const symbol = symRaw != null && String(symRaw).trim() !== "" ? String(symRaw).trim() : null;
  const sideRaw = get("side");
  const side = normalizeSide(sideRaw);
  if (sideRaw != null && String(sideRaw).trim() !== "" && side == null) {
    warnings.push(
      flag(
        "info",
        "ambiguous_side",
        `第 ${rowNo} 行：方向「${String(sideRaw).trim()}」无法判定，按空处理`,
        `Row ${rowNo}: side "${String(sideRaw).trim()}" unrecognized (treated as unknown)`,
        { symbol },
      ),
    );
  }

  const entryRaw = get("entryTime");
  const entryTime = entryRaw != null ? parseDate(entryRaw, opts) : null;
  if (entryRaw != null && String(entryRaw).trim() !== "" && entryTime == null) {
    warnings.push(
      flag(
        "warn",
        "unparseable_date",
        `第 ${rowNo} 行：开仓时间「${String(entryRaw).trim()}」无法解析，该笔不参与时间窗口检测`,
        `Row ${rowNo}: entry time "${String(entryRaw).trim()}" unparseable (excluded from time-window checks)`,
        { symbol },
      ),
    );
  }

  const exitRaw = get("exitTime");
  const exitTime = exitRaw != null ? parseDate(exitRaw, opts) : null;
  if (exitRaw != null && String(exitRaw).trim() !== "" && exitTime == null) {
    warnings.push(
      flag(
        "warn",
        "unparseable_date",
        `第 ${rowNo} 行：平仓时间「${String(exitRaw).trim()}」无法解析`,
        `Row ${rowNo}: exit time "${String(exitRaw).trim()}" unparseable`,
        { symbol },
      ),
    );
  }

  const pnl = parseNumber(get("pnl"), loc);
  if ((get("pnl") == null || String(get("pnl")).trim() === "") && pnl == null) {
    warnings.push(
      flag(
        "warn",
        "missing_pnl",
        `第 ${rowNo} 行：缺 P&L，无法判定盈亏`,
        `Row ${rowNo}: missing P&L (cannot classify win/loss)`,
        { symbol },
      ),
    );
  }

  const pnlPct = parseNumber(get("pnlPct"), loc);
  const accountBefore = parseNumber(get("accountBefore"), loc);
  const size = parseNumber(get("size"), loc);
  const stop = parseNumber(get("stop"), loc);
  const target = parseNumber(get("target"), loc);
  const riskPct = parseNumber(get("riskPct"), loc);
  const hasPlan = stop != null || target != null || riskPct != null;
  const plan = hasPlan ? { stop, target, riskPct } : null;
  const tags = parseTags(get("tags"));

  const trade = {
    id: idRaw != null && String(idRaw).trim() !== "" ? String(idRaw).trim() : null,
    symbol,
    side,
    entryTime,
    exitTime,
    pnl: pnl == null ? 0 : pnl,
    pnlPct,
    accountBefore,
    size,
    tags,
    plan,
  };

  // 空行判定：无任何可用信息 → 跳过
  const keep =
    pnl != null ||
    pnlPct != null ||
    entryTime != null ||
    exitTime != null ||
    side != null ||
    symbol != null ||
    size != null ||
    accountBefore != null;
  if (!keep) {
    warnings.push(flag("warn", "empty_row", `第 ${rowNo} 行：无可用字段，已跳过`, `Row ${rowNo}: no usable fields (skipped)`, null));
  }
  return { trade, warnings, keep };
}

// 顶层：raw（CSV/JSON 串或对象/数组）→ { ok, source, trades, warnings, stats }。
// 形态自动探测 → 解析 → 建列映射 → 逐行归一 → 汇总告警 + 统计。graceful：坏输入不抛。
export function importJournal(raw, opts = {}) {
  const fmt = detectFormat(raw, opts);
  const parsed = fmt === "json" ? parseJSON(raw, opts) : parseCSV(raw, opts);
  const warnings = [...(parsed.warnings || [])];

  if (!parsed.ok) {
    return {
      ok: false,
      source: fmt,
      trades: [],
      warnings,
      stats: {
        rowsIn: 0,
        rowsOut: 0,
        skipped: 0,
        warnings: warnings.length,
        columns: parsed.headers || [],
        source: fmt,
      },
    };
  }

  const colMap = buildColMap(parsed.headers, opts);
  if (colMap.warnings && colMap.warnings.length) warnings.push(...colMap.warnings);

  const trades = [];
  let skipped = 0;
  parsed.rows.forEach((row, idx) => {
    const { trade, warnings: rowWarnings, keep } = normalizeRow(row, colMap, { rowNo: idx + 1, opts });
    warnings.push(...rowWarnings);
    if (keep) trades.push(trade);
    else skipped++;
  });

  const hasBad = warnings.some((w) => w.level === "bad");
  const ok = trades.length > 0 && !hasBad;
  if (ok && warnings.length === 0) {
    warnings.unshift(
      flag(
        "good",
        "clean_import",
        `干净导入 ${trades.length} 笔（无解析告警）`,
        `Clean import of ${trades.length} trades (no parse warnings)`,
        null,
      ),
    );
  }

  return {
    ok,
    source: fmt,
    trades,
    warnings,
    stats: {
      rowsIn: parsed.rows.length,
      rowsOut: trades.length,
      skipped,
      warnings: warnings.length,
      columns: Object.keys(colMap.map),
      source: fmt,
    },
  };
}

// 便捷一步：导入 + 行为体检（镜像 buildJournalPrompt 的「一步到位」范式）。
// 返回 { audit, importReport }；audit = runJournal(trades) 可直接喂 LLM。
export function auditJournal(raw, opts = {}) {
  const report = importJournal(raw, opts);
  const audit = runJournal(report.trades, opts.thresholds);
  return { audit, importReport: report };
}

// 从已归一的 trades[] 抽取「每笔收益率序列（小数，0.05=+5%）」，供 lib/performance 的
// tradeScorecard 直接消费。优先 pnl/accountBefore（最稳，不依赖「pnl%」列的语义歧义）；
// 缺 accountBefore 时退回 pnlPct/100（把该列视为百分数，如 5→0.05）；两者皆无则该笔跳过。
// 仅收有限值并保持文件顺序（= 时间序，记分卡依赖顺序算连亏/回撤/CAGR）。纯函数、确定性、不抛；
// opts.returnMode="pct" 时一律按 pnlPct/100（适配只导出百分比、不导出账户余额的券商）。
export function toReturnSeries(trades, opts = {}) {
  const mode = opts.returnMode === "pct" ? "pct" : "auto";
  const out = [];
  for (const t of trades || []) {
    if (!t || typeof t !== "object") continue;
    let r = null;
    if (mode === "pct") {
      r = t.pnlPct != null ? t.pnlPct / 100 : null;
    } else if (t.pnl != null && t.accountBefore != null && t.accountBefore !== 0) {
      r = t.pnl / t.accountBefore;
    } else if (t.pnlPct != null) {
      r = t.pnlPct / 100;
    }
    if (Number.isFinite(r)) out.push(r);
  }
  return out;
}

// 测试用：导出内部原语（便于锚定解析行为）。
export const __test = {
  ALIAS,
  flag,
  parseNumber,
  parseDate,
  toMsEpoch,
  normalizeSide,
  canonOf,
  buildColMap,
  parseCSV,
  parseJSON,
  parseTags,
  detectFormat,
  normalizeRow,
  toReturnSeries,
};