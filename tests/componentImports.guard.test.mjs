import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

// §guard{componentImports} 守卫：JSX 组件 / hooks 调用必须有绑定（import 或本地定义）。
// 背景：pages/paper.js 曾使用 <EmptyState> 而未导入——空 trades（所有新用户）点「历史/绩效」
// 即 ReferenceError，整页落入 ErrorBoundary。3011 个单测全绿也拦不住：测试只测纯函数，不渲染组件。
// 本守卫静态扫描 pages/(除 api) + components/，杜绝整类「渲染即崩」bug 复发。
// 解析为字符串/注释感知的正则启发式：先剥注释（避免注释里的 <Foo/> 假阳性），
// 再收集绑定（import、const/let/var/function/class、export default function、参数解构），
// 最后对照 JSX 大写标签与 useXxx( 调用。范围外（pages/api）无 JSX，不影响。

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (dir.endsWith("pages") && f === "api") continue; // api 路由无 JSX
      walk(p, out);
    } else if (f.endsWith(".js")) out.push(p);
  }
  return out;
}

// 字符串感知的注释剥离：// 行注释、/* */ 块注释 → 清空；字符串/模板字面量保留（含转义）。
function stripComments(src) {
  let out = "";
  let i = 0;
  const n = src.length;
  let state = "code"; // code | sq | dq | tpl | line | block
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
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

function collectBindings(src, bindings) {
  let m;
  const impRe = /import\s+(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\}|([A-Za-z_$][\w$]*))?\s+from/g;
  while ((m = impRe.exec(src))) {
    if (m[1]) bindings.add(m[1]);
    if (m[2]) m[2].split(",").forEach((s) => { const t = s.split(" as ").pop().trim(); if (t) bindings.add(t); });
    if (m[3]) bindings.add(m[3]);
  }
  const defRe = /(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g;
  while ((m = defRe.exec(src))) bindings.add(m[1]);
  const expRe = /export\s+default\s+function\s+([\w$]+)/g;
  while ((m = expRe.exec(src))) bindings.add(m[1]);
  // 参数解构绑定：function App({ Component, pageProps }) / ({ lang }) => …
  const paramRe = /\(\s*\{([^}]*)\}\s*\)/g;
  while ((m = paramRe.exec(src))) {
    m[1].split(",").forEach((s) => {
      const t = s.split("=")[0].split(":").pop().trim();
      if (/^[A-Za-z_$][\w$]*$/.test(t)) bindings.add(t);
    });
  }
}

function findUnbound(file) {
  const src = stripComments(readFileSync(file, "utf8"));
  const bindings = new Set();
  collectBindings(src, bindings);
  const findings = [];
  const rel = file.slice(root.length + 1);

  // JSX 大写标签（含 <Foo.Bar> 取根名）
  const jsxRe = /<([A-Z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)[\s>/]/g;
  let m;
  const seen = new Set();
  while ((m = jsxRe.exec(src))) {
    const name = m[1].split(".")[0];
    if (bindings.has(name) || seen.has(name)) continue;
    seen.add(name);
    const line = src.slice(0, m.index).split("\n").length;
    findings.push(`<${name}> used at line ${line} but not imported/defined`);
  }

  // hooks 调用 useXxx(
  const hookRe = /\b(use[A-Z][\w$]*)\s*\(/g;
  const seenHooks = new Set();
  while ((m = hookRe.exec(src))) {
    const name = m[1];
    if (bindings.has(name) || seenHooks.has(name)) continue;
    seenHooks.add(name);
    const line = src.slice(0, m.index).split("\n").length;
    findings.push(`${name}() called at line ${line} but not imported/defined`);
  }
  return findings.map((f) => `${rel}: ${f}`);
}

test("§guard{componentImports}: every JSX component & hook call has a binding", () => {
  const files = [];
  walk(join(root, "pages"), files);
  walk(join(root, "components"), files);
  assert.ok(files.length > 100, `expected to scan the full UI surface, got ${files.length} files`);
  const findings = [];
  for (const f of files) findings.push(...findUnbound(f));
  assert.deepEqual(
    findings,
    [],
    "Unbound JSX components / hooks crash at render time (ReferenceError → ErrorBoundary fallback).\n" +
      findings.join("\n") +
      "\nFix: add the missing import (or definition) in the listed file(s)."
  );
});