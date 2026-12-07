import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// tests/deadUi.guard.test.mjs — Batch 6「死 UI / UX 反模式」全站守卫。
// 背景：自动化审计（/tmp/audit_dead_ui.mjs 同源逻辑）在 178 个客户端文件中只发现
// 5 处命中，其中 4 处已修复（ebooks/[slug].js 三处原生 alert、putseller.js 死按钮），
// 1 处为文案误报（admin/settle.js 字符串 "confirm (write)"）。本守卫锁死干净基线：
//  ① 全站扫描：死链接 href="#"、空 onClick、原生 alert、语句位 confirm/prompt、
//     TODO/FIXME 残留、无 handler 且非 submit 的 <button>
//  ② 定点回归：ebooks 内联报错 + 滚动解锁区；putseller WatchlistButton；dashboard 诚实副标题
// 半径排除 pages/api/**（服务端路由，UI 模式不适用；console.* 是那里既定惯例，
//   已由 clientConsole.guard.test.mjs 单独管辖）。
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

function collect(dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (["node_modules", ".next", ".git", "out", "public", "tests", "api"].includes(e)) continue;
      collect(p, out);
    } else if (e.endsWith(".js") || e.endsWith(".jsx")) out.push(p);
  }
  return out;
}
const clientFiles = [...collect(join(ROOT, "pages")), ...collect(join(ROOT, "components"))];
const read = (p) => readFileSync(p, "utf8");
const rel = (p) => p.slice(ROOT.length + 1);

test("§deadui{sweep} 全站无死链接/空handler/原生弹窗/无handler按钮/TODO残留", () => {
  const offenders = { deadHash: [], emptyClick: [], alert: [], confirmPrompt: [], todo: [], buttonNoClick: [] };
  for (const f of clientFiles) {
    const src = read(f);
    if (/href=["']#["']/.test(src)) offenders.deadHash.push(rel(f));
    if (/onClick=\{\s*\(\)\s*=>\s*(\{\s*\}|null|undefined)\s*\}/.test(src)) offenders.emptyClick.push(rel(f));
    // 原生 alert：裸调用（排除 window.alert 之外的 .alert( 属性访问误报）
    if (/(?<![.\w])alert\s*\(/.test(src)) offenders.alert.push(rel(f));
    // confirm/prompt 只抓语句位（行首）——字符串文案里的 "confirm (write)" 不算
    if (/(?:^|\n)\s*(?:window\.)?(?:confirm|prompt)\s*\(/.test(src)) offenders.confirmPrompt.push(rel(f));
    if (/(TODO|FIXME|HACK|XXX)[：:]/.test(src)) offenders.todo.push(rel(f));
    // <button 标签内无 onClick 且非 submit（多行标签：[^>]* 跨行到标签结束）
    const BUTTON_RE = /<button\b[^>]*/g;
    let m;
    while ((m = BUTTON_RE.exec(src))) {
      if (!/onClick/.test(m[0]) && !/type=["']submit["']/.test(m[0])) {
        offenders.buttonNoClick.push(rel(f));
        break;
      }
    }
  }
  for (const [kind, files] of Object.entries(offenders)) {
    assert.deepEqual(files, [], `${kind} 违规文件: ${files.join(", ")}`);
  }
  assert.ok(clientFiles.length > 100, `扫描半径应覆盖全站客户端文件（实际 ${clientFiles.length}）`);
});

test("§ebooks{inline} 全文加载报错内联化（role=alert）+ 锁定下载滚动到解锁区", () => {
  const src = read(join(ROOT, "pages/ebooks/[slug].js"));
  assert.doesNotMatch(src, /alert\s*\(/, "不得再有原生 alert");
  assert.match(src, /const \[fullError, setFullError\] = useState\(""\)/, "内联报错状态存在");
  assert.match(src, /setFullError\(""\)/, "重试/切语言时清空报错");
  assert.match(src, /role="alert"/, "内联报错带 role=alert（可访问性）");
  assert.match(src, /id="unlock-box"/, "解锁区有锚点 id");
  assert.match(src, /scrollIntoView\(\{ behavior: "smooth", block: "center" \}\)/, "锁定下载平滑滚动到解锁区");
  assert.match(src, /"#unlock-box"/, "锁定下载 href 是真实锚点（不再是死 #）");
});

test("§putseller{watchlist} 死「卖 Put」按钮 → WatchlistButton 真实收藏动作", () => {
  const src = read(join(ROOT, "pages/putseller.js"));
  assert.match(src, /import WatchlistButton from "\.\.\/components\/WatchlistButton"/, "复用既定收藏组件");
  assert.match(src, /<WatchlistButton ticker=\{r\.ticker\} \/>/, "表格操作列渲染收藏按钮");
  assert.doesNotMatch(src, /actionSell/, "actionSell 双语字典键已删（防死文案残留）");
});

test("§dashboard{honesty} 副标题如实反映订阅状态（有订阅不再谎称 Free·体验中）", () => {
  const src = read(join(ROOT, "pages/dashboard.js"));
  assert.match(
    src,
    /subs\.length > 0\s*\?\s*lang === "en"\s*\?\s*"Subscription active"\s*:\s*"订阅已生效"/,
    "有生效订阅 → 双语「订阅已生效 / Subscription active」",
  );
  assert.match(src, /\$\{L\.freePlan\} · \$\{L\.trialing\}/, "无订阅仍显示 Free/体验（原行为保留）");
  assert.doesNotMatch(src, />\{L\.freePlan\} · \{L\.trialing\}<\/p>/, "旧的写死副标题已移除");
});

test("§admin{cancel} 管理台 prompt 取消必须中止 + audit 404 文案括号闭合", () => {
  for (const f of ["pages/admin/review.js", "pages/admin/privacy.js"]) {
    const src = read(join(ROOT, f));
    assert.doesNotMatch(
      src,
      /window\.prompt\([^)]*\)\s*\|\|/,
      `${f}: prompt 取消（null）不得被 || 兜底成空值继续执行状态流转`,
    );
    assert.match(src, /if \(note === null\) return;/, `${f}: 取消须显式中止`);
  }
  const audit = read(join(ROOT, "pages/admin/audit.js"));
  assert.match(
    audit,
    /it\.id \+ \(lang === "en" \? "\)" : "）"\)/,
    "audit 404 消息补上对应语言的右括号（字典值左括号未闭合）",
  );
});

test("§contact{mailto} 联系表单走诚实 mailto 通道，不再假装已发送", () => {
  const src = read(join(ROOT, "pages/contact.js"));
  assert.doesNotMatch(src, /消息已发送/, "旧的假成功文案已删除");
  assert.doesNotMatch(src, /Message sent — we'll get back to you soon/, "旧的 EN 假成功文案已删除");
  assert.match(src, /mailto:weacond@gmail\.com\?subject=/, "提交打开预填的邮件客户端");
  assert.match(src, /window\.location\.href = href/, "真正触发 mailto 导航");
  assert.match(src, /formHint/, "提交前明示通道（预期管理）");
  assert.match(src, /setSent\(false\)/, "提供「返回修改」回路");
});

test("§fire{invalid} 无效状态渲染专门的错误文案，不再重复页面副标题", () => {
  const src = read(join(ROOT, "pages/fire.js"));
  assert.doesNotMatch(
    src,
    /\) : <p className="text-slate-400 text-sm">\{L\.subtitle\}<\/p>/,
    "旧的「无效→重复副标题」渲染已移除",
  );
  assert.match(src, /\{L\.invalid\}/, "无效分支渲染 L.invalid");
  assert.match(src, /invalid: "参数无效或无解/, "zh 字典有 invalid 键");
  assert.match(src, /invalid: "Invalid parameters or no solution/, "en 字典有 invalid 键");
});

// ── Batch 8：字典治理（双语键位对齐 / 死键清零）─────────────────────────────
// 背景：/tmp/audit_dict_parity.mjs + /tmp/audit_dead_dict_keys.mjs 同源逻辑。
// parity 审计 140 个双语字典文件 0 缺口；死键审计曾命中 53 键，分诊后 26 键真死
// （10 文件，zh+en 对称删除：指标页预设标签实由 lib 的 label/labelEn 供给、paper
// 空态用 EmptyState 组件、signals 历史区用 SignalHistory 组件等），27 键为计算访问
// 误报（adx/risk/stochastic/strategies×2 经 L[变量] 动态取键，豁免）。

const DICT_RE = (name) => new RegExp(`const ${name}\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`);

function extractDicts(src) {
  const out = {};
  for (const name of ["zh", "en"]) {
    const m = src.match(DICT_RE(name));
    if (m) out[name] = `{${m[1]}\n}`;
  }
  return out;
}

// eval 字典字面量；遇「X is not defined」（如 mcp.js 的 ${TOOL_COUNT} 插值）注入桩重试
function evalDict(text) {
  const stubs = [];
  for (let i = 0; i < 6; i++) {
    const body = text.replace(/^\{/, "return {").replace(/\}$/, "};");
    try {
      return eval(`(() => { ${stubs.join(" ")} ${body} })()`);
    } catch (e) {
      const m = String(e.message).match(/^(\w+) is not defined/);
      if (!m) throw e;
      stubs.push(`const ${m[1]} = 0;`);
    }
  }
  throw new Error("stub loop exhausted");
}

function deepKeys(obj, prefix = "") {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    keys.push(full);
    if (v && typeof v === "object" && !Array.isArray(v)) keys.push(...deepKeys(v, full));
  }
  return keys;
}

const dictFiles = clientFiles.filter((f) => {
  const d = extractDicts(read(f));
  return d.zh && d.en;
});

test("§dict{parity} 所有双语字典键位与数组长度对齐（EN 模式不得渲染 undefined）", () => {
  assert.ok(dictFiles.length > 100, `字典文件覆盖数应过百（实际 ${dictFiles.length}）`);
  const problems = [];
  for (const f of dictFiles) {
    const { zh, en } = extractDicts(read(f));
    let zhObj, enObj;
    try {
      zhObj = evalDict(zh);
      enObj = evalDict(en);
    } catch (e) {
      problems.push(`${rel(f)}: eval 失败（${e.message}）`);
      continue;
    }
    const zhKeys = new Set(deepKeys(zhObj));
    const enKeys = new Set(deepKeys(enObj));
    for (const k of zhKeys) if (!enKeys.has(k)) problems.push(`${rel(f)}: en 缺键 ${k}`);
    for (const k of enKeys) if (!zhKeys.has(k)) problems.push(`${rel(f)}: zh 缺键 ${k}`);
    for (const k of zhKeys) {
      const zv = k.split(".").reduce((o, p) => (o == null ? o : o[p]), zhObj);
      const ev = k.split(".").reduce((o, p) => (o == null ? o : o[p]), enObj);
      if (Array.isArray(zv) && Array.isArray(ev) && zv.length !== ev.length) {
        problems.push(`${rel(f)}: ${k} 数组长度 zh=${zv.length} en=${ev.length}`);
      }
    }
  }
  assert.deepEqual(problems, [], `字典对齐违规:\n${problems.join("\n")}`);
});

test("§dict{deadKeys} 字典无死键（无 L[计算访问 的文件其每个顶层键都必须被引用）", () => {
  const problems = [];
  for (const f of dictFiles) {
    const src = read(f);
    // 计算访问豁免：L[变量] 动态取键，键名不以字面量出现（adx/risk/stochastic/strategies）
    if (/L\[/.test(src)) continue;
    const { zh } = extractDicts(src);
    let obj;
    try {
      obj = evalDict(zh);
    } catch {
      continue; // eval 失败已由 §dict{parity} 管辖，不重复报错
    }
    // 组件代码 = 源码挖掉 zh/en 两个字典块
    let code = "";
    let last = 0;
    const spans = ["zh", "en"]
      .map((n) => src.match(DICT_RE(n)))
      .filter(Boolean)
      .map((m) => [m.index, m.index + m[0].length])
      .sort((a, b) => a[0] - b[0]);
    for (const [a, b] of spans) {
      code += src.slice(last, a);
      last = b;
    }
    code += src.slice(last);
    const dead = [];
    for (const key of Object.keys(obj)) {
      const reDot = new RegExp(`\\.${key}\\b`);
      const reBracket = new RegExp(`\\["${key}"\\]|\\['${key}'\\]`);
      if (!reDot.test(code) && !reBracket.test(code)) dead.push(key);
    }
    if (dead.length) problems.push(`${rel(f)}: ${dead.join(", ")}`);
  }
  assert.deepEqual(problems, [], `死键违规:\n${problems.join("\n")}`);
});

test("§dict{indicatorPresets} 指标页预设选项由 lib 双语 label 供给（不回退到页内字典）", () => {
  for (const name of ["aroon", "cci", "williams", "supertrend"]) {
    const src = read(join(ROOT, "pages", `${name}.js`));
    assert.match(
      src,
      /lang === "en" \? p\.labelEn : p\.label/,
      `${name}: 预设 <option> 必须用 lib 的 labelEn/label（单一事实来源）`,
    );
  }
});