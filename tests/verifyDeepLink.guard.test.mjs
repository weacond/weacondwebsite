import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const verifySrc = readFileSync(join(__dirname, "..", "pages", "verify.js"), "utf8");
const zh = verifySrc.match(/const zh = \{([\s\S]*?)\n\};/)[1];
const en = verifySrc.match(/const en = \{([\s\S]*?)\n\};/)[1];

// ── 深链接收：/verify?payload= 紧凑负载 → 自动预填 + 自动重验（人性化：一次点击闭环）──
test("§verify{deeplink} 深链守卫：isReady 门 + JSON 保护 + 紧凑展开 + 高亮 + 双语", () => {
  assert.match(verifySrc, /import \{ useRouter \} from "next\/router"/, "import useRouter");
  assert.match(verifySrc, /const \[deepLinkFresh, setDeepLinkFresh\] = useState\(false\)/, "深链高亮状态声明");
  assert.match(verifySrc, /if \(!router\.isReady\) return;/, "isReady 门防 hydration 竞态");
  assert.match(verifySrc, /router\.query && router\.query\.payload/, "读取 payload 查询参数");
  assert.match(verifySrc, /try \{ parsed = JSON\.parse\(payload\); \} catch \{ setResult\(\{ status: "invalid", reason: L\.reasonJson \}\); return; \}/, "坏负载走 invalid 三态（不抛）");
  assert.match(verifySrc, /specFromCandlesMeta\(\{ strategy: parsed\.strategy, params: parsed\.params, config: parsed\.config, n: cm\.n, start: cm\.start, end: cm\.end \}\)/, "紧凑负载先展开 spec（与 handleVerify 同构）");
  assert.match(verifySrc, /setResult\(verifyLedgerEntry\(norm\.entry\)\);/, "自动重验");
  assert.match(verifySrc, /setDeepLinkFresh\(true\);/, "高亮标记");
  assert.match(verifySrc, /deepLinkFresh \? "ring-2 ring-indigo-300" : ""/, "结果卡高亮环");
  assert.match(verifySrc, /deepLinkFresh && <p className="text-xs text-indigo-600 mb-2">\{L\.deepLinkNote\}<\/p>/, "深链来源说明");
  assert.match(zh, /deepLinkNote:/, "zh deepLinkNote");
  assert.match(en, /deepLinkNote:/, "en deepLinkNote");
});

// ── 人性化工件：复制摘要（/backtest DSR）与 pending 解释（/strategies）──
test("§verify{deeplink} 人性化工件：DSR 复制摘要键 + pending title 解释齐备", () => {
  const btSrc = readFileSync(join(__dirname, "..", "pages", "backtest.js"), "utf8");
  const btZh = btSrc.match(/const zh = \{([\s\S]*?)\n\};/)[1];
  const btEn = btSrc.match(/const en = \{([\s\S]*?)\n\};/)[1];
  for (const k of ["dsrCopy", "dsrCopied"]) {
    assert.match(btZh, new RegExp(k + ":"), "bt zh " + k);
    assert.match(btEn, new RegExp(k + ":"), "bt en " + k);
  }
  assert.match(btSrc, /const \[dsrCopied, setDsrCopied\] = useState\(false\)/, "bt 复制状态声明");
  assert.match(btSrc, /dsr\.assumptions \|\| \[\]/, "复制摘要含假设披露（诚实）");
  const stSrc = readFileSync(join(__dirname, "..", "pages", "strategies.js"), "utf8");
  const stZh = stSrc.match(/const zh = \{([\s\S]*?)\n\};/)[1];
  const stEn = stSrc.match(/const en = \{([\s\S]*?)\n\};/)[1];
  for (const k of ["fpPendingTitle", "fpUnverifiedTitle", "fpBadgeTitle"]) {
    assert.match(stZh, new RegExp(k + ":"), "st zh " + k);
    assert.match(stEn, new RegExp(k + ":"), "st en " + k);
  }
});

// ── 分享卡：台账条目 → 可粘贴社群的 Markdown 验证凭证（诚实：demo 声明 + 紧凑负载）──
test("§verify{share} 分享卡：按钮接线 + demo 声明 + 双语键 + 负载与深链同构", () => {
  assert.match(verifySrc, /const buildShareCard = \(item, lang, L\) =>/, "buildShareCard 签名（语言感知）");
  assert.match(verifySrc, /copyFp\(buildShareCard\(item, lang, L\), `share-\$\{e\.id \|\| i\}`\)/, "分享按钮接线（复用 copyFp）");
  assert.match(verifySrc, /if \(e\.demo\) lines\.push/, "demo 条目必带演示声明（不掩盖）");
  assert.match(verifySrc, /L\.shareDemoNote/, "演示声明文案走字典");
  assert.match(verifySrc, /candlesMeta: \{/, "负载含窗口元数据（与深链/紧凑格式同构）");
  for (const k of ["shareBtn", "shareCopied", "shareDemoNote"]) {
    assert.match(zh, new RegExp(k + ":"), "zh " + k);
    assert.match(en, new RegExp(k + ":"), "en " + k);
  }
});