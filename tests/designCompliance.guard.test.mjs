// tests/designCompliance.guard.test.mjs — 波十一 · 设计系统合规守卫
//
// 锁三件事，任一退化即 fail（源码层子串/解析断言，抗格式漂移，对齐 platformContract 风格）：
//  1. WCAG 对比度：lib/contrast.js 的 DESIGN_TOKEN_PAIRS 逐对实算，任何一对低于其
//     声明最低档（正文 4.5:1 / UI 3:1）即 fail。金融 UI 的对比度是合规问题：
//     免责声明/口径徽章/风险警示对比度不足 = 没展示。
//  2. 令牌一致性：tailwind.config.js 的 brand/signal 色阶必须与 contrast.js 注册表
//     同源（抽取双方十六进制集合对照），改一边不改另一边即 fail。
//  3. wc- 组件类契约：styles/globals.css 必须带齐 wc-btn/wc-card/wc-badge 及
//     焦点环/禁用态/四态徽章类（页面 JSX 依赖这些类做视觉升级）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DESIGN_TOKEN_PAIRS,
  SIGNAL_MAP,
  contrastRatio,
  WCAG,
  hexToRgb,
} from "../lib/contrast.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1. 对比度全量实算（禁止抽查）────────────────────────────────────────────
test("design tokens：全部色对满足 WCAG AA（逐对实算）", () => {
  assert.ok(DESIGN_TOKEN_PAIRS.length >= 20, `色对注册表过小（${DESIGN_TOKEN_PAIRS.length}），疑似被删`);
  const bad = [];
  for (const p of DESIGN_TOKEN_PAIRS) {
    // 先验证色值本身合法（hexToRgb 对非法输入抛错）
    hexToRgb(p.fg);
    hexToRgb(p.bg);
    const ratio = contrastRatio(p.fg, p.bg);
    assert.ok(
      ratio >= p.min,
      `${p.id}: 对比度 ${ratio.toFixed(2)}:1 < 最低 ${p.min}:1（${p.note}）`,
    );
    if (ratio < p.min) bad.push(`${p.id}=${ratio.toFixed(2)}`);
  }
  assert.deepEqual(bad, [], "以下色对不达标");
});

test("design tokens：纯函数自检（已知值抽查）", () => {
  assert.equal(contrastRatio("#000000", "#FFFFFF"), 21, "黑/白应为 21:1");
  assert.ok(Math.abs(contrastRatio("#FFFFFF", "#FFFFFF") - 1) < 1e-9, "同色应为 1:1");
  assert.equal(WCAG.AA_NORMAL, 4.5);
  assert.equal(WCAG.AA_LARGE, 3);
  assert.throws(() => hexToRgb("#GGG"), "非法色值必须抛错（fail loud）");
});

// ── 2. tailwind 色阶与 contrast.js 同源（声明集 = 求值集 = 注册表集）────────
test("tailwind.config.js 的色板与 lib/contrast.js PALETTES 同源（三方一致）", () => {
  const cfgSrc = readSrc("tailwind.config.js");
  const hexes = (s) => new Set((s.match(/#[0-9a-fA-F]{6}/g) || []).map((h) => h.toUpperCase()));

  // (a) tailwind.config.js 必须从 contrast.js 求值 PALETTES（不许手抄色值）
  assert.ok(cfgSrc.includes("loadPalettes"), "tailwind.config.js 应通过 loadPalettes() 从 contrast.js 取色板");
  assert.ok(!/brand:\s*\{/.test(cfgSrc), "tailwind.config.js 不应手抄 brand 色阶（事实源在 contrast.js）");

  // (b) 复刻 tailwind.config.js 的求值逻辑，断言求值成功且与 PALETTES 声明一致
  const m = /export const PALETTES = (\{[\s\S]*?\n\});/.exec(readSrc("lib/contrast.js"));
  assert.ok(m, "lib/contrast.js 应含可解析的 PALETTES 字面量");
  const evaluated = new Function(`return ${m[1]};`)();
  for (const k of ["brand", "signal", "slate", "neutral", "badge"]) {
    assert.ok(evaluated[k], `PALETTES 应含 ${k} 色板`);
  }

  // (c) 注册表用到的每个色值必须在 PALETTES 里声明（令牌同源，防止注册表私藏色值）
  const paletteHexes = new Set(
    Object.values(evaluated).flatMap((scale) => Object.values(scale).map((h) => String(h).toUpperCase())),
  );
  const tokenHexes = hexes(DESIGN_TOKEN_PAIRS.map((p) => p.fg + p.bg).join(""));
  const missing = [...tokenHexes].filter((h) => !paletteHexes.has(h));
  assert.deepEqual(
    missing,
    [],
    `contrast.js 注册表的色值未在 PALETTES 声明（令牌不同源）：${missing.join(", ")}`,
  );

  // (d) 四态语义映射的 solid 档必须全部 ≥ AA_NORMAL 配白字（实底徽章纪律）
  for (const [state, map] of Object.entries(SIGNAL_MAP)) {
    const ratio = contrastRatio("#FFFFFF", map.solid);
    assert.ok(
      ratio >= WCAG.AA_NORMAL,
      `SIGNAL_MAP.${state}.solid 配白字仅 ${ratio.toFixed(2)}:1 < 4.5:1（实底徽章不得用 600 档）`,
    );
  }
});

// ── 3. wc- 组件类契约（globals.css）────────────────────────────────────────
test("globals.css 带齐 wc- 组件类（按钮/卡片/徽章/焦点环/禁用/四态）", () => {
  const css = readSrc("styles/globals.css");
  for (const cls of [
    ".wc-btn", // 按钮基类
    ".wc-btn-primary", // 主按钮（brand-600 实底）
    ".wc-btn-secondary", // 次按钮（描边）
    ".wc-card", // 卡片
    ".wc-badge", // 徽章基类
    ".wc-badge-live", // live 态
    ".wc-badge-partial", // partial 态
    ".wc-badge-demo", // demo/估算态
    ".wc-badge-danger", // danger 态
    ".wc-focus", // 焦点环（WCAG 2.4.7）
    "wc-btn:disabled", // 禁用态
  ]) {
    assert.ok(css.includes(cls), `globals.css 缺 ${cls}`);
  }
});