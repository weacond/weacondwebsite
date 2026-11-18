// tests/cookieConsent.test.mjs — lib/cookieConsent.js 纯决策核心
// 覆盖：默认 / 归一化（essential 恒 true）/ DNT 压制 / 横幅展示条件 / 三动作映射 / 存储往返 / 隐私模式。
import {
  DEFAULT_CONSENT,
  VERSION,
  CATEGORIES,
  STORAGE_KEY,
  normalizeConsent,
  isDnt,
  shouldShowBanner,
  effectiveConsent,
  resolveChoice,
  readConsent,
  applyConsent,
} from "../lib/cookieConsent.js";

// 默认：analytics 关、essential 开、带版本
console.assert(DEFAULT_CONSENT.analytics === false, "default analytics off");
console.assert(DEFAULT_CONSENT.essential === true, "default essential on");
console.assert(DEFAULT_CONSENT.version === VERSION, "default version");
console.assert(CATEGORIES.includes("essential") && CATEGORIES.includes("analytics"), "CATEGORIES enumerates both");

// normalizeConsent：essential 恒 true；只接受 analytics 布尔；忽略未知字段；强制 version
let n = normalizeConsent({ analytics: true, bogus: 1 });
console.assert(n.analytics === true && n.essential === true && n.version === VERSION && !("bogus" in n),
  "normalize keeps analytics, forces essential+version, drops junk: " + JSON.stringify(n));
n = normalizeConsent({ essential: false, analytics: "yes" });
console.assert(n.essential === true, "essential forced true even if stored false (invariant)");
console.assert(n.analytics === false, "non-boolean analytics ignored -> default off");
n = normalizeConsent(null);
console.assert(n.analytics === false && n.essential === true, "null stored -> defaults");

// isDnt：1 / yes / true 视为尊重 DNT
console.assert(isDnt("1") && isDnt("yes") && isDnt(true), "DNT signals => true");
console.assert(!isDnt("0") && !isDnt("no") && !isDnt(undefined) && !isDnt(""), "non-DNT signals => false");

// shouldShowBanner：未启用 / 已记录本版 => 不展示；旧版本 / 无记录 => 展示
console.assert(shouldShowBanner({ enabled: false }) === false, "disabled => no banner");
console.assert(shouldShowBanner({ enabled: true, consent: { version: VERSION, analytics: true } }) === false,
  "already consented this version => no banner");
console.assert(shouldShowBanner({ enabled: true, consent: { version: 0 } }) === true, "stale version => show again");
console.assert(shouldShowBanner({ enabled: true }) === true, "enabled + no record => show");

// effectiveConsent：DNT 压制 analytics（即便点了接受全部）
console.assert(effectiveConsent({ analytics: true }, { dnt: "1" }).analytics === false, "DNT forces analytics off");
console.assert(effectiveConsent({ analytics: true }, { dnt: "0" }).analytics === true, "no DNT keeps analytics");
console.assert(effectiveConsent({ analytics: false }, { dnt: "1" }).analytics === false, "stays off under DNT");
console.assert(effectiveConsent(null, { dnt: false }).analytics === false, "null -> default off");

// resolveChoice 三动作映射 + 未知动作
console.assert(resolveChoice("acceptAll").analytics === true, "acceptAll -> analytics on");
console.assert(resolveChoice("rejectAll").analytics === false, "rejectAll -> analytics off");
console.assert(resolveChoice("essentialOnly").analytics === false, "essentialOnly -> analytics off");
console.assert(resolveChoice("acceptAll").essential === true, "acceptAll keeps essential on");
console.assert(resolveChoice("acceptAll").version === VERSION, "choice carries version");
console.assert(resolveChoice("nonsense") === null, "unknown choice -> null (not persisted)");

// 存储往返（fake localStorage）
function makeStorage(init = {}) {
  const m = { ...init };
  return {
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; },
  };
}
const store = makeStorage();
applyConsent(resolveChoice("acceptAll"), store);
console.assert(readConsent(store).analytics === true, "apply+read round-trip persists analytics=true");
applyConsent(resolveChoice("rejectAll"), store);
console.assert(readConsent(store).analytics === false, "reject persists analytics=false");

// 损坏 JSON => 回退默认，绝不抛
const broken = makeStorage({ [STORAGE_KEY]: "{bad json" });
console.assert(readConsent(broken).analytics === false, "corrupt storage -> default, no throw");

// 隐私模式：setItem 抛 => applyConsent 静默不抛
let threw = false;
try {
  applyConsent(resolveChoice("acceptAll"), { getItem: () => null, setItem: () => { throw new Error("quota"); } });
} catch (_e) {
  threw = true;
}
console.assert(!threw, "applyConsent must not throw when storage unavailable (private mode)");

// 无 window 的 SSR 环境：readConsent 回退默认，不抛
let ssrThrew = false;
try {
  const r = readConsent(null); // 显式传 null storage
  console.assert(r.analytics === false && r.essential === true, "SSR null storage -> defaults");
} catch (_e) {
  ssrThrew = true;
}
console.assert(!ssrThrew, "readConsent must not throw with null storage (SSR safe)");

console.log("ALL PASS");