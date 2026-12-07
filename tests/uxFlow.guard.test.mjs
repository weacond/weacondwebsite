import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// tests/uxFlow.guard.test.mjs — Batch 4/5 修复的静态守卫（防三类 bug 复发）：
//  ① /compare 首屏空白（落地即跑 + 切 preset 即时重跑；纯本地计算才可自动跑）
//  ② 结果里固化显示名（切语言留旧名）——必须存 key、渲染时解析
//  ③ /copilot 与 /ai 的云端聊天死胡同（聊天 UI 只在本地模型 ready 时出现，
//     无 WebGPU 用户被文案承诺的「云端降级」永远困在模型选择页——同 bug 类出现两次，
//     此守卫确保两页逃生舱同时存在且行为一致）
const __dirname = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(__dirname, "..", "pages", p), "utf8");
const compareSrc = read("compare.js");
const copilotSrc = read("copilot.js");
const aiSrc = read("ai.js");
const dictBlock = (src, name) => src.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n\\};`))[1];

// ── ① /compare 落地即对比（禁止回到「点击开始对比」空白首屏）──
test("§compare{autorun} 落地自动跑 + 切 preset 即时重跑（纯本地计算，零配额风险）", () => {
  assert.match(
    compareSrc,
    /useEffect\(\(\) => \{\s*runCompare\(\);[\s\S]*?\}, \[preset\]\);/,
    "mount 自动跑 + [preset] 依赖切换重跑",
  );
  // 自动跑的安全前提必须写在注释里（只有纯本地计算才可自动跑；网络/配额页禁止照搬）
  assert.match(compareSrc, /本页无 REAL 概念/, "注释披露无配额风险的前提");
  assert.match(compareSrc, /零网络零配额/, "注释披露纯本地计算前提");
});

// ── ② /compare 显示名渲染时解析（禁止跑批时固化名字）──
test("§compare{i18n} 结果只存 key，策略名渲染时经 strategyName 解析", () => {
  assert.match(compareSrc, /return \{ key, result \};/, "结果行只存 { key, result }");
  assert.match(compareSrc, /const strategyName = \(key\) =>/, "渲染时解析助手存在");
  assert.match(compareSrc, /lang === "en" \? def\.nameEn \|\| def\.name : def\.name/, "按当前语言选 nameEn/name");
  // 表头与相关性热图都必须走 strategyName（≥2 处；防两处漂移）
  const uses = compareSrc.match(/strategyName\(r\.key\)/g) || [];
  assert.ok(uses.length >= 2, `表头+热图都用 strategyName（实际 ${uses.length} 处）`);
  // 指标分流文案双语 key
  for (const [name, block] of [["zh", dictBlock(compareSrc, "zh")], ["en", dictBlock(compareSrc, "en")]]) {
    assert.match(block, /expandAll: \(core, total\)/, `${name} expandAll(core, total)`);
  }
});

// ── ③ /copilot 与 /ai 云端聊天逃生舱（同 bug 类两次， parity 守卫）──
test("§chat{cloud} /copilot 与 /ai 云端聊天逃生舱一致（无 WebGPU / 加载失败不再死胡同）", () => {
  for (const [label, src] of [["copilot", copilotSrc], ["ai", aiSrc]]) {
    // cloudChat 状态存在
    assert.match(src, /const \[cloudChat, setCloudChat\] = useState\(false\)/, `${label}: cloudChat 状态`);
    // 无 WebGPU → mount 即进云端聊天（不等用户点任何按钮）
    assert.match(src, /if \(ok === false\) setCloudChat\(true\)/, `${label}: 无 WebGPU 自动进云端聊天`);
    // 聊天渲染门不再被 status==="ready" 单条件困死
    assert.match(src, /status !== "ready" && !cloudChat/, `${label}: 渲染门含 !cloudChat`);
    // 加载失败框有显式救援按钮
    assert.match(src, /\{L\.cloudChatResume\}/, `${label}: 救援按钮`);
    // 纯云端头部诚实标注（☁️ 云端对话 + processedCloud 徽章）
    assert.match(src, /cloudChat && !engine \? \(/, `${label}: 云端头部诚实分支`);
    assert.match(src, /\{L\.cloudChatTitle\}/, `${label}: cloudChatTitle`);
    // 纯云端且无 WebGPU → 隐藏「切换模型」（没有可切的本地模型）
    assert.match(src, /!\(cloudChat && !engine && webgpuSupported === false\)/, `${label}: 纯云端隐藏切换入口`);
    // 回模型选择时重置 cloudChat（防状态残留）
    assert.match(src, /setCloudChat\(false\)/, `${label}: switchModel 重置 cloudChat`);
    // 隐私脚注随模式切换（云端模式不得继续宣称「数据不出设备」）
    assert.match(
      src,
      /cloudChat && !engine \? "☁️ " \+ L\.cloudModeHint : "🔒 " \+ L\.privacyNote/,
      `${label}: 隐私脚注按模式切换`,
    );
    // 双语 key 齐全
    for (const name of ["zh", "en"]) {
      const block = dictBlock(src, name);
      for (const k of ["cloudChatTitle", "cloudChatResume"]) {
        assert.match(block, new RegExp(k + ":"), `${label} ${name} ${k}`);
      }
    }
  }
});