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