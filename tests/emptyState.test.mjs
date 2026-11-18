// tests/emptyState.test.mjs — 空态文案单一事实源契约
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState,
  hasCta,
  EMPTY_KINDS,
} from "../lib/emptyState.js";

// 形状：每个已知 kind 在 zh/en 下都返回 { icon, title, body, cta? }
for (const kind of EMPTY_KINDS) {
  test(`emptyState(${kind}, zh/en) 形状一致`, () => {
    for (const lang of ["zh", "en"]) {
      const s = emptyState(kind, { lang });
      assert.equal(typeof s.icon, "string", "icon");
      assert.ok(s.icon.length > 0, `${kind}/${lang} icon 非空`);
      assert.equal(typeof s.title, "string", "title");
      assert.ok(s.title.length > 0, `${kind}/${lang} title 非空`);
      assert.equal(typeof s.body, "string", "body");
      assert.ok(s.body.length > 0, `${kind}/${lang} body 非空`);
      assert.ok(
        s.cta === null || (s.cta && typeof s.cta.label === "string" && typeof s.cta.href === "string"),
        `${kind}/${lang} cta 形状`
      );
      // 有 CTA 时 href 必须是站内路径
      if (s.cta) assert.ok(s.cta.href.startsWith("/"), `${kind}/${lang} cta.href 为站内路径`);
    }
  });
}

test("lang 归一：undefined / 非法 → zh；en → 英文", () => {
  assert.equal(emptyState("positions").title, emptyState("positions", { lang: "zh" }).title);
  assert.notEqual(emptyState("positions", { lang: "zh" }).title, emptyState("positions", { lang: "en" }).title);
  assert.equal(emptyState("positions", { lang: "xx" }).title, emptyState("positions", { lang: "zh" }).title);
});

test("未知 kind → 兜底文案（不抛错、有 body、无 cta）", () => {
  const s = emptyState("does-not-exist", { lang: "zh" });
  assert.ok(s.body.length > 0, "兜底 body 非空");
  assert.equal(s.cta, null, "兜底无 cta");
  assert.equal(hasCta("does-not-exist"), false);
});

test("心理学：降焦虑 / 正向框架关键词在场（zh）", () => {
  const positions = emptyState("positions", { lang: "zh" }).body;
  assert.match(positions, /真金白银|无风险/, "positions 应强调无风险/不碰真金白银");
  const subs = emptyState("subscriptions", { lang: "zh" }).body;
  assert.match(subs, /压力|可退|可取消/, "subscriptions 应降压力（可退/可取消/无压力）");
  const perf = emptyState("performance", { lang: "zh" }).body;
  assert.match(perf, /学习|镜子|纪律/, "performance 应正向重构为学习/镜子/纪律");
  const ebooks = emptyState("ebooks", { lang: "zh" }).body;
  assert.match(ebooks, /不必一次|每天|一章/, "ebooks 应降过载（不必一次看完）");
});

test("cta.href 指向有效站内路径", () => {
  const hrefs = EMPTY_KINDS.map((k) => emptyState(k, { lang: "zh" }).cta);
  for (const cta of hrefs) {
    if (cta) assert.ok(["/paper", "/performance", "/signals", "/ebooks", "/pricing", "/learning"].includes(cta.href), `href ${cta.href} 应在已知站内路径内`);
  }
});

test("返回新对象：调用方改 cta 不污染单一事实源", () => {
  const a = emptyState("positions", { lang: "zh" });
  a.cta.href = "/hacked";
  const b = emptyState("positions", { lang: "zh" });
  assert.notEqual(a.cta, b.cta, "两次调用 cta 非同一引用");
  assert.equal(b.cta.href, "/paper", "单一事实源未被污染");
});

test("hasCta：positions/watchlist 有，_default 无", () => {
  assert.equal(hasCta("positions"), true);
  assert.equal(hasCta("watchlist"), true);
  assert.equal(hasCta("nope"), false);
});
