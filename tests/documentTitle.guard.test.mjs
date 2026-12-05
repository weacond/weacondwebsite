// tests/documentTitle.guard.test.mjs — 守卫：渲染可见 <h1> 的路由页必须设置 document <title>
//
// 为什么有牙：document title 是浏览器标签/书签/搜索引擎结果的第一署名。曾有 12 个页面
//   （7 指标页 adx/aroon/cci/osc-compare/stochastic/supertrend/williams + 5 admin 页）
//   渲染 <h1>{L.title}</h1> 却没有 <title>——标签页只显示裸域名，SEO/收藏/多标签辨识度全失。
//   已修复，本守卫锁死该不变量防回归。
//
// 边界（刻意不抓）：不渲染 <h1> 的页（如 auth/callback 瞬时重定向页，只读 document.title）
//   不在本守卫半径内；components/ 里的片段组件同理（非路由页）。
// 实现要点：三条豁免通道——字面 <title>、document.title = 赋值（effect 内设题）、
//   无 <h1>（不渲染标题即无此义务）。正则无需花括号感知（<h1 与 <title> 都是简单开标签）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// `<h1` 后跟空白、`>`、或行尾/文末——多行元素 `<h1` 单独成行时（下一行才是 className），
// 该行以 `<h1` 收尾，朴素 /<h1[\s>]/ 会漏配导致 findIndex=-1（本守卫初版即栽在此，已修）。
const HAS_H1 = /<h1(?:[\s>]|$)/;
const HAS_TITLE = /<title>/;
const SETS_DOCUMENT_TITLE = /document\.title\s*=/;

// 返回该源码的 title 违规（渲染 <h1> 但既无字面 <title> 也无 document.title 赋值）。
function titleViolations(src) {
  if (!HAS_H1.test(src)) return []; // 不渲染标题 → 无义务
  if (HAS_TITLE.test(src)) return []; // 字面 <title>（含 <Head><title>…）
  if (SETS_DOCUMENT_TITLE.test(src)) return []; // effect 内显式设题
  const lines = src.split("\n");
  const i = lines.findIndex((l) => HAS_H1.test(l));
  return [{ line: i + 1, text: lines[i].trim().slice(0, 100) }];
}

test("§seo{documentTitle} pages/ 路由页渲染 <h1> 均设置 document <title>", () => {
  const dirPath = path.join(root, "pages");
  const files = fs
    .readdirSync(dirPath, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".js") || f.endsWith(".jsx"));
  const all = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(dirPath, f), "utf8");
    for (const v of titleViolations(src)) all.push(`pages/${f}:${v.line}: ${v.text}`);
  }
  assert.deepEqual(
    all,
    [],
    "存在渲染 <h1> 但未设置 document <title> 的页面（标签页显示裸域名，SEO/收藏/辨识度受损）：\n" + all.join("\n")
  );
});

// 守卫有效性（正向对照）
test("§seo{documentTitle} 守卫有效性：违规被抓出 + 三条豁免通道不误报", () => {
  // 违规：渲染 <h1> 但无任何 title 通道
  assert.ok(
    titleViolations('export default function P(){return(<main><h1 className="x">T</h1></main>)}').length >= 1,
    "有 <h1> 无 <title> 必须被抓出"
  );
  // 豁免 1：字面 <title>（含 Head 内）
  assert.equal(
    titleViolations('return(<><Head><title>{L.title}</title></Head><h1>{L.title}</h1></>)').length,
    0,
    "字面 <title> 不应误报"
  );
  // 豁免 2：document.title 赋值
  assert.equal(
    titleViolations('useEffect(()=>{document.title = L.title},[]);return <h1>{L.title}</h1>').length,
    0,
    "document.title= 赋值不应误报"
  );
  // 豁免 3：不渲染 <h1>（瞬时重定向页）
  assert.equal(
    titleViolations('return <p>Redirecting…</p>; // document.title 读取但非赋值').length,
    0,
    "无 <h1> 的页不应被抓"
  );
  // 多行 <h1>（属性换行）也应识别
  assert.ok(
    titleViolations(['return (', '  <main>', '    <h1', '      className="x">', '      T', '    </h1>', '  </main>', ')'].join("\n")).length >= 1,
    "多行 <h1> 元素应被识别"
  );
});