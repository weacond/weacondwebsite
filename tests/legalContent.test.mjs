// tests/legalContent.test.mjs — lib/legalContent.js 结构与合规条款守卫
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  TERMS_SECTIONS,
  PRIVACY_SECTIONS,
  REFUND_SECTIONS,
  REFUND_META,
  PLATFORM_JURISDICTION,
} from "../lib/legalContent.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function hasBilingualFields(list, tag) {
  const ids = new Set();
  for (const s of list) {
    assert.ok(s.id, `${tag} entry has id`);
    assert.ok(s.zh && s.zh.h && s.zh.p, `${s.id} has zh h/p`);
    assert.ok(s.en && s.en.h && s.en.p, `${s.id} has en h/p`);
    assert.ok(!ids.has(s.id), `${s.id} unique`);
    ids.add(s.id);
  }
}

test("TERMS/PRIVACY 章节双语字段完整且 id 唯一", () => {
  hasBilingualFields(TERMS_SECTIONS, "TERMS");
  hasBilingualFields(PRIVACY_SECTIONS, "PRIVACY");
});

test("合规必备条款存在（适用法律/终止/数据源/跨境/删除）", () => {
  const terms = new Set(TERMS_SECTIONS.map((s) => s.id));
  for (const id of ["governing-law", "changes", "termination", "data-sourcing"]) {
    assert.ok(terms.has(id), `TERMS has ${id}`);
  }
  const privacy = new Set(PRIVACY_SECTIONS.map((s) => s.id));
  for (const id of ["cross-border", "deletion"]) {
    assert.ok(privacy.has(id), `PRIVACY has ${id}`);
  }
});

test("PLATFORM_JURISDICTION 结构存在（上线前必填 governingLaw）", () => {
  assert.ok(PLATFORM_JURISDICTION && typeof PLATFORM_JURISDICTION === "object");
  assert.equal(typeof PLATFORM_JURISDICTION.governingLaw, "string");
  assert.equal(typeof PLATFORM_JURISDICTION.contactEmail, "string");
  assert.ok(PLATFORM_JURISDICTION.contactEmail.includes("@"), "contactEmail is an email");
});

test("适用法律条款：渲染已定法域的真实管辖声明（默认马来西亚，env 可覆盖）", () => {
  const gov = TERMS_SECTIONS.find((s) => s.id === "governing-law");
  assert.ok(gov);
  // 波二十二决策（2026-12-10）：业主=马来西亚（SSM 独资）→ 默认法域 Malaysia。
  // 条款文本必须渲染实际 governingLaw（与 env 覆盖机制同源，永不为中性占位）。
  assert.ok(
    typeof PLATFORM_JURISDICTION.governingLaw === "string" && PLATFORM_JURISDICTION.governingLaw.trim().length > 0,
    "governingLaw 非空"
  );
  assert.ok(gov.zh.p.includes(PLATFORM_JURISDICTION.governingLaw), "条款应渲染真实法域");
  assert.ok(gov.zh.p.length > 0, "条款非空");
});

test("REFUND 章节双语字段完整且 id 唯一", () => {
  hasBilingualFields(REFUND_SECTIONS, "REFUND");
});

test("退款政策覆盖关键要素（范围/申请/处理/窗口/数字商品/拒付）", () => {
  const ids = new Set(REFUND_SECTIONS.map((s) => s.id));
  for (const id of ["scope", "request", "processing", "window", "digital", "chargeback"]) {
    assert.ok(ids.has(id), `REFUND has ${id}`);
  }
  assert.ok(REFUND_META && REFUND_META.zh.title && REFUND_META.en.title, "REFUND_META 双语标题");
});

test("退款政策页 / Footer / sitemap / terms 交叉链接全部就位", () => {
  const page = fs.readFileSync(path.join(__dirname, "..", "pages", "refund.js"), "utf8");
  assert.ok(page.includes("REFUND_SECTIONS"), "refund 页消费 REFUND_SECTIONS");
  assert.ok(page.includes('path="/refund"'), "refund 页 SEO path=/refund");
  const footer = fs.readFileSync(path.join(__dirname, "..", "components", "Footer.js"), "utf8");
  assert.ok(footer.includes('href="/refund"'), "Footer 含 /refund 链接");
  assert.ok(footer.includes("退款政策") && footer.includes("Refund Policy"), "Footer 双语标签");
  const sitemapSrc = fs.readFileSync(path.join(__dirname, "..", "lib", "sitemap.js"), "utf8");
  assert.ok(sitemapSrc.includes('"/refund"'), "sitemap CORE_ROUTES 含 /refund");
  const sub = TERMS_SECTIONS.find((s) => s.id === "subscription");
  assert.ok(sub && sub.link && sub.link.href === "/refund", "terms §4 → /refund 交叉链接");
});