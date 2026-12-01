import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

// ============================================================================
// 重依赖懒加载 回归守卫（Heavy-Dep Lazy-Loading Invariants）
//
// 背景（性能审计结论）：本仓库运行依赖里 @mlc-ai/web-llm（端侧 LLM/WASM/WebGPU，
// 单 chunk 约 6MB 原始 / 2MB gzip）是绝对体量最大的依赖；@supabase/supabase-js 客户端
// 也有可观体积。二者若被任何页面/共享组件【静态 import】，会被打进首页初始 JS，
// 直接砸首屏 LCP / 移动端 TBT / Core Web Vitals。
//
// 现仓库已正确把它们做成【按需动态 import】：
//   - web-llm 仅在 lib/ai.js 经 `await import("@mlc-ai/web-llm")` 加载（0 静态 import）
//   - supabase 客户端经 lib/supabase.js 单一封装，且调用方（如 login）动态 import 该封装
//
// 本守卫把这条纪律【源码级】锁死（不依赖 .next 构建产物，故可随普通 `npm test` 跑）：
//   任何未来 PR 误把重依赖写成顶部静态 import、或新增 echarts/plotly/three 等重型可视化
//   库静态引入，都会让此测试 fail，而非悄悄把首屏打回 2MB+。
//
// 双层：(1) 直接断言关键重依赖「零静态 import」；(2) 通用扫描，列出所有重依赖的静态
//   import 违例，作为回归哨兵。
// ============================================================================

// 需强制「动态 import、零静态」的重型客户端依赖（首屏敏感）
const MUST_BE_DYNAMIC = [
  { dep: "@mlc-ai/web-llm", why: "端侧 LLM/WASM/WebGPU，~6MB，必须按需加载" },
];

// 重型可视化/3D 库：本仓库未使用，但若有人引入应强制动态（静态进首屏=灾难）
const HEAVY_VIZ = ["echarts", "plotly.js", "three", "d3", "@tensorflow/tfjs", "onnxruntime-web"];

const SRC_DIRS = ["pages", "components", "lib"];

function walk(dir, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else if (/\.(js|jsx|mjs)$/.test(name) && !name.endsWith(".test.mjs")) acc.push(full);
  }
  return acc;
}

function sourceFiles() {
  const files = [];
  for (const d of SRC_DIRS) {
    const p = path.join(ROOT, d);
    if (fs.existsSync(p)) files.push(...walk(p));
  }
  return files;
}

// 取文件正文，剥离注释行，避免把注释里的 `import` 误判为真实静态 import。
function stripComments(src) {
  return src
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n");
}

// 判定某依赖是否存在【顶部静态 import】（排除 `await import(...)` / 动态 `import(...)`）。
// 静态形态：`import X from "dep"` / `import {Y} from "dep"` / `import "dep"` /
//           `import * as X from "dep"`，且同一行不含 `await import(`。
function countStaticImports(files, dep) {
  const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // 顶部静态 import 语句：行首 import ... from "dep" 或行首 import "dep"
  const staticRe = new RegExp(
    `(^|\\n)\\s*import\\b[^;]*?\\bfrom\\s+['\"]${escaped}['\"]|(^|\\n)\\s*import\\s+['\"]${escaped}['\"]`,
  );
  let n = 0;
  const offenders = [];
  for (const f of files) {
    const code = stripComments(fs.readFileSync(f, "utf8"));
    const rel = path.relative(ROOT, f);
    const m = code.match(staticRe);
    if (m) {
      // 排除「同一处其实是 await import」的误命中：若该文件对该 dep 的动态 import 数 ≥ 命中数，则可能误判
      const dynamicRe = new RegExp(`(?:await\\s+)?import\\s*\\(\\s*['\"]${escaped}['\"]\\s*\\)`, "g");
      const dyn = (code.match(dynamicRe) || []).length;
      if (dyn === 0) {
        n++;
        offenders.push(rel);
      }
    }
  }
  return { n, offenders };
}

test("重依赖 web-llm 仅动态 import：0 个顶部静态 import", () => {
  const files = sourceFiles();
  for (const { dep, why } of MUST_BE_DYNAMIC) {
    const { n, offenders } = countStaticImports(files, dep);
    assert.equal(n, 0, `${dep} 出现 ${n} 处顶部静态 import（${why}）：${offenders.join(", ")}`);
  }
});

test("重依赖 web-llm 确实被动态 import（≥1，确保按需加载路径存在而非被误删）", () => {
  const files = sourceFiles();
  for (const { dep } of MUST_BE_DYNAMIC) {
    const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const dynRe = new RegExp(`(?:await\\s+)?import\\s*\\(\\s*['\"]${escaped}['\"]\\s*\\)`, "g");
    let dyn = 0;
    for (const f of files) dyn += (stripComments(fs.readFileSync(f, "utf8")).match(dynRe) || []).length;
    assert.ok(dyn >= 1, `${dep} 未发现动态 import（按需加载路径可能被误删）`);
  }
});

test("重型可视化/3D 库未被静态引入首屏（若引入须动态）", () => {
  const files = sourceFiles();
  for (const dep of HEAVY_VIZ) {
    const { n, offenders } = countStaticImports(files, dep);
    assert.equal(
      n,
      0,
      `${dep} 出现 ${n} 处顶部静态 import（重型可视化库不得进首屏；如需请改动态 import）：${offenders.join(", ")}`,
    );
  }
});

test("supabase-js 客户端经单一封装边界：仅 lib/supabase.js 静态引入该 npm 包", () => {
  const files = sourceFiles();
  const direct = files.filter((f) => {
    const rel = path.relative(ROOT, f);
    const code = stripComments(fs.readFileSync(f, "utf8"));
    return /(^|\n)\s*import\b[^;]*?\bfrom\s+['"]@supabase\/supabase-js['"]/.test(code);
  }).map((f) => path.relative(ROOT, f));
  // 唯一允许的静态引入点是 lib/supabase.js 这个封装边界；其余调用方须动态 import 该封装。
  assert.deepEqual(
    direct,
    ["lib/supabase.js"],
    `@supabase/supabase-js 的直接静态 import 应为唯一封装 lib/supabase.js，实得：${JSON.stringify(direct)}`,
  );
});
