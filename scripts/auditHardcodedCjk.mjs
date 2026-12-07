/**
 * auditHardcodedCjk.mjs — 全站「硬编码中文 / EN 模式泄漏」静态审计（零依赖，node 直跑）
 *
 * 背景：站点中英双语（各页内置 zh/en 字典或 locale 容器）。真实缺陷 = EN 模式渲染路径
 *   出现 CJK（英文 UI 显示中文）。本脚本扫描 pages/（排除 api/ 服务端路由）+ components/，
 *   报告无法被「已知双语模式」解释的 CJK 命中，供人工分诊。
 *
 * 抑制规则（已知盲区 / 有意设计，自动豁免；每条都有真实案例背书）：
 *   1. zh 字典区域：`const zhXxx = {…}` 与 `const XXX_ZH = {…}`（名字基，括号深度匹配）。
 *      案例：Navbar labels、backtest SORT_LABELS、admin LOCALE_ZH、CandleChart CTRL_ZH。
 *   2. 双语文案容器：`const X = { … zh: … … en: … }`（块内同时存在顶层 zh/en 键）。
 *      案例：putseller meta、CookieConsent COPY、submit ERR_MSG。
 *   3. zh-only JSON-LD FAQ 数组（结构化数据给搜索引擎，不渲染为 UI 文案）：
 *      AI_FAQ / HOME_FAQ / SIGNALS_FAQ。案例：pages/ai.js、pages/index.js、pages/signals.js。
 *   4. 上下文标记（命中 ±400 字符内）：`en:` 键、`xxxEn`/`_en`/`_zh` 配对命名、
 *      `lang === "en"` 三元、`en ?`/`zh ?` 短三元、`ZH` 容器名等。
 *      案例：dashboard TASKS title_zh/title_en、signals VERDICT_ZH/EN、CrossLinks `{en ? …}`。
 *   5. 显式允许清单 ALLOW（文件级/行级 + 理由）：双语报告标题（performance.js buildAuditReport
 *      的「中文 / English」并排设计）、/zh 语言别名页（zh.js，noindex，中文标题有意）。
 *
 * 边界（诚实声明）：文本启发式探测不到「渲染路径泄漏」——数据对象带 zh/en 对、但某个字段
 *   （如 mcp.js ENV_VARS 的 def）被无条件渲染的情况（该案例已人工修复）。此类需人工审查；
 *   本脚本是分诊辅助工具，不是正确性证明。
 *
 * 退出码：存在未豁免命中 → 1（可挂 pre-commit / 手动巡检）；全部豁免或干净 → 0。
 * 用法：node scripts/auditHardcodedCjk.mjs
 */
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const CJK = /[\u4e00-\u9fff]/;
const WINDOW = 400; // 命中前后上下文窗口（字符）；长英文三元分支需要比旧版 150 更宽

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (dir.endsWith("pages") && f === "api") continue; // 服务端路由不在半径
      walk(p, out);
    } else if (f.endsWith(".js")) out.push(p);
  }
  return out;
}

// 剥离注释（保留字符串内容；转义感知），避免注释里的 CJK 误报。
function stripComments(src) {
  let out = "";
  let i = 0;
  const n = src.length;
  let state = "code";
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (state === "code") {
      if (c === "/" && d === "/") { state = "line"; i += 2; continue; }
      if (c === "/" && d === "*") { state = "block"; i += 2; continue; }
      if (c === "'") { state = "sq"; out += c; i++; continue; }
      if (c === '"') { state = "dq"; out += c; i++; continue; }
      if (c === "`") { state = "tpl"; out += c; i++; continue; }
      out += c; i++; continue;
    }
    if (state === "line") { if (c === "\n") { state = "code"; out += c; } i++; continue; }
    if (state === "block") { if (c === "*" && d === "/") { state = "code"; i += 2; continue; } i++; continue; }
    if (c === "\\") { out += c + (src[i + 1] || ""); i += 2; continue; }
    if ((state === "sq" && c === "'") || (state === "dq" && c === '"') || (state === "tpl" && c === "`")) {
      state = "code"; out += c; i++; continue;
    }
    out += c; i++;
  }
  return out;
}
// 从 openIdx（指向 { 或 [）起做深度匹配，返回闭括号后一位的索引。
function matchBracket(s, openIdx) {
  const open = s[openIdx];
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    const c = s[i];
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

// 收集「豁免区域」：[start,end) 索引对。
function exemptRegions(src) {
  const regions = [];
  const add = (re) => {
    for (const m of src.matchAll(re)) {
      const open = src.indexOf(m[0].endsWith("[") ? "[" : "{", m.index);
      if (open < 0) continue;
      const end = matchBracket(src, open);
      if (end > 0) regions.push([m.index, end]);
    }
  };
  // 1. 名字基 zh 区域（zhXxx / XXX_ZH）
  add(/const\s+(?:zh\w*|\w*_ZH)\s*=\s*[\[{]/g);
  // 3. zh-only JSON-LD FAQ 数组（不渲染为 UI；见头部注释规则 3）
  add(/const\s+(?:AI_FAQ|HOME_FAQ|SIGNALS_FAQ)\s*=\s*\[/g);
  // 2. 双语文案容器：const X = {…} 且块内同时有 zh: 与 en: 键
  for (const m of src.matchAll(/const\s+\w+\s*=\s*\{/g)) {
    const open = src.indexOf("{", m.index);
    if (open < 0) continue;
    const end = matchBracket(src, open);
    if (end < 0) continue;
    const block = src.slice(open, end);
    if (/(^|[{,]\s*)zh\s*:/.test(block) && /(^|[{,]\s*)en\s*:/.test(block)) {
      regions.push([m.index, end]);
    }
  }
  return regions;
}

// 上下文里存在任一「英文对译/双语选择」标记 → 视为已双语处理。
const EN_MARK =
  /\ben\s*:|[a-z]En\b|\b_en\b|_en\b|_zh\b|ZH\b|\ben\s*\?|\bzh\s*\?|lang\s*===?\s*["']en["']|lang\s*===?\s*["']zh["']/;

// 5. 显式允许清单：{ file, reason, line?(正则，命中行才豁免) }；line 缺省 = 整个文件。
const ALLOW = [
  {
    file: "pages/performance.js",
    reason: "buildAuditReport 输出「中文 / English」并排的双语报告标题与免责声明（有意设计，lang 只切换正文摘要）",
    line: /Trading Behaviour Audit|computed on-device/,
  },
  {
    file: "pages/zh.js",
    reason: "/zh 语言别名页（noindex, nofollow），中文 <title> 有意为之",
  },
  {
    file: "pages/index.js",
    reason: "meta keywords 为中英混排单串（既有惯例，搜索引擎不分语言；title/description 已双语三元）",
    line: /投资教育,理性投资/,
  },
  {
    file: "pages/backtest.js",
    reason: "lang×reproducibleSpec 嵌套三元：英文分支两段长文案合计超出窗口，已人工核实双语完整",
    line: /以下为创作者发布的公开回测绩效/,
  },
  {
    file: "pages/signals/[ticker].js",
    reason: "getStaticProps meta description 的 lang 三元模板串：英文分支（约 L38–46）超出窗口，已人工核实双语完整",
    line: /三引擎信号：盈利概率|95% 区间|教育性参考，非投资建议/,
  },
  {
    file: "pages/ebooks.js",
    reason: "meta keywords 为中英混排单串（同 index.js 惯例）",
    line: /name="keywords"/,
  },
  {
    file: "pages/pricing.js",
    reason: "记录 i18n 历史修复的注释（非渲染代码）；stripComments 受 JSX 文本撇号干扰未能剥离，显式豁免",
    line: /i18n 修复|付费决策页/,
  },
  {
    file: "pages/xirr.js",
    reason: "PRESETS[].label 为文档化死兜底——zh/en 字典 presetLabels 全覆盖同集合 id（i18nPresetLabels.guard.test 守卫），渲染永不回退到中文 label",
    line: /label:/,
  },
];

const files = [];
walk(join(root, "pages"), files);
walk(join(root, "components"), files);

const report = [];
let reviewCount = 0;
for (const file of files) {
  const rel = file.slice(root.length + 1);
  const src = stripComments(readFileSync(file, "utf8"));
  const regions = exemptRegions(src);
  const inExempt = (idx) => regions.some(([s, e]) => idx >= s && idx < e);
  const allow = ALLOW.filter((a) => a.file === rel);
  const hits = [];
  for (let i = 0; i < src.length; i++) {
    if (!CJK.test(src[i])) continue;
    if (inExempt(i)) continue;
    const lineNo = src.slice(0, i).split("\n").length;
    if (hits.length && hits[hits.length - 1].line === lineNo) continue;
    const ctx = src.slice(Math.max(0, i - WINDOW), i + WINDOW);
    if (EN_MARK.test(ctx)) continue; // 附近有据英文对译 → 非问题
    const lineText = src.split("\n")[lineNo - 1];
    if (allow.some((a) => !a.line || a.line.test(lineText))) continue; // 显式允许清单
    const ctxShort = src.slice(Math.max(0, i - 40), i + 40).replace(/\n/g, " ");
    hits.push({ line: lineNo, ctx: ctxShort });
  }
  if (hits.length) {
    reviewCount += hits.length;
    report.push(`\n=== ${rel} (${hits.length} 待审) ===`);
    hits.slice(0, 15).forEach((h) => report.push(`  L${h.line}: …${h.ctx}…`));
    if (hits.length > 15) report.push(`  … +${hits.length - 15} more`);
  }
}

console.log(report.length ? report.join("\n") : "CLEAN — 无未豁免的硬编码单语言 CJK");
if (report.length) {
  console.log("\nALLOW 清单（有意豁免，勿删）：");
  for (const a of ALLOW) console.log(`  - ${a.file}: ${a.reason}`);
}
console.log(`\nScanned ${files.length} files · review hits: ${reviewCount}`);
// 用 exitCode 而非 process.exit()：管道输出时 stdout 写入是异步的，立即 exit 会截断报告。
process.exitCode = reviewCount > 0 ? 1 : 0;
