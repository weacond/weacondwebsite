// scripts/checkBooks.mjs — 波二十七：书本内容质量/一致性机械筛查（判据见 PLAN.md 波二十七预登记）
// 只筛查不改书；输出 JSON 到 stdout（flags + 计数）。人工裁定另做。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "private/ebooks/content");
const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".md"));
const slugs = [...new Set(files.map((f) => f.replace(/(\.cn)?\.md$/, "")))].sort();
const flags = [];
const add = (check, slug, lang, line, excerpt) =>
  flags.push({ check, slug, lang, line, excerpt: excerpt.slice(0, 140) });

const index = JSON.parse(fs.readFileSync(path.join(ROOT, "public/ebooks/index.json"), "utf8"));
const indexSlugs = new Set((Array.isArray(index) ? index : index.books || []).map((b) => b.slug || b.id));

const read = (slug, lang) => fs.readFileSync(path.join(DIR, `${slug}${lang === "cn" ? ".cn" : ""}.md`), "utf8");

// C1 结构
for (const slug of slugs) {
  for (const lang of ["en", "cn"]) {
    const f = `${slug}${lang === "cn" ? ".cn" : ""}.md`;
    if (!fs.existsSync(path.join(DIR, f))) { add("C1-missing", slug, lang, 0, f); continue; }
    const t = read(slug, lang);
    if (!/^#\s+\S/m.test(t)) add("C1-title", slug, lang, 1, t.slice(0, 80));
    if (!/免责声明|Disclaimer/i.test(t)) add("C1-disclaimer", slug, lang, 0, "no disclaimer section");
    if (t.length < 2000) add("C1-length", slug, lang, 0, `len=${t.length}`);
  }
  const en = read(slug, "en");
  const cn = read(slug, "cn");
  const chap = (t) => (t.match(/^#\s+(第\s*\d+\s*章|Chapter\s+\d+)/gm) || []).length;
  if (Math.abs(chap(en) - chap(cn)) > 1)
    add("C1-chapter-parity", slug, "both", 0, `en=${chap(en)} cn=${chap(cn)}`);
}

// C2 翻译完整性
for (const slug of slugs) {
  const en = read(slug, "en");
  const cn = read(slug, "cn");
  const cnChars = (cn.match(/[一-鿿]/g) || []).length;
  const enWords = (en.match(/[A-Za-z]+/g) || []).length;
  const ratio = cnChars / Math.max(enWords, 1);
  if (ratio < 1.2 || ratio > 2.6) add("C2-ratio", slug, "both", 0, `cnChars=${cnChars} enWords=${enWords} ratio=${ratio.toFixed(2)}`);
}

// C3' 数字离群 + C4' 算式候选 + C7 过期年份 + C8 占位
for (const slug of slugs) {
  for (const lang of ["en", "cn"]) {
    const lines = read(slug, lang).split("\n");
    lines.forEach((ln, i) => {
      // C3'（收紧版，见 PLAN 波二十七修正注）：仅"回报主张相邻"的百分比 >30
      for (const m of ln.matchAll(/(?:年化|annual(?:ized)?(?:\s+return)?|annual return|compound(?:ed)?\s+(?:return|growth)|CAGR)[^%\n]{0,60}?(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*(?:年化|每年|per\s+year|annual)/gi)) {
        const v = parseFloat(m[1] ?? m[2]);
        if (v > 30) add("C3-outlier", slug, lang, i + 1, ln);
      }
      // C4'（收紧版）：复利/CAGR 且含等号且含真实算式运算（^ 或 × 或 (1+r)）
      if (/(复利|compound|CAGR)/i.test(ln) && /=/.test(ln) && (/\^|[×x*]|\(\s*1(\.\d+)?\s*\)|（\s*1(\.\d+)?\s*）/.test(ln)))
        add("C4-calc-candidate", slug, lang, i + 1, ln);
      const yr = ln.match(/20(2[7-9]|[3-9]\d)\b/);
      if (yr) add("C7-future-year", slug, lang, i + 1, ln);
      if (/TODO|TBD|FIXME|Lorem ipsum|\{\{.*?\}\}/.test(ln)) add("C8-placeholder", slug, lang, i + 1, ln);
    });
  }
}

// C5 跨书重复（en 稿 5-gram 包含度）
const shingles = new Map();
for (const slug of slugs) {
  const words = (read(slug, "en").match(/[A-Za-z]+/g) || []).map((w) => w.toLowerCase());
  const s = new Set();
  for (let i = 0; i + 5 <= words.length; i++) s.add(words.slice(i, i + 5).join(" "));
  shingles.set(slug, s);
}
const pairs = [];
for (let i = 0; i < slugs.length; i++) {
  for (let j = i + 1; j < slugs.length; j++) {
    const A = shingles.get(slugs[i]);
    const B = shingles.get(slugs[j]);
    let inter = 0;
    const [small, big] = A.size < B.size ? [A, B] : [B, A];
    for (const g of small) if (big.has(g)) inter++;
    const cont = inter / Math.max(small.size, 1);
    if (cont > 0.6) pairs.push([slugs[i], slugs[j], cont.toFixed(2)]);
  }
}
for (const [a, b, c] of pairs) add("C5-duplicate", a, "en", 0, `with ${b} containment=${c}`);

// C6 链接：站内解析 + 外链抽样
const extSeen = new Set();
const extTasks = [];
for (const slug of slugs) {
  for (const lang of ["en", "cn"]) {
    const lines = read(slug, lang).split("\n");
    lines.forEach((ln, i) => {
      for (const m of ln.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
        const url = m[1];
        if (url.startsWith("#")) continue;
        if (url.startsWith("/") || url.startsWith("#")) {
          const ok = fs.existsSync(path.join(ROOT, "pages", url)) || fs.existsSync(path.join(ROOT, "public", url)) ||
            fs.existsSync(path.join(ROOT, "pages", url.slice(1), "index.js")) || indexSlugs.has(url.split("/").pop());
          if (!ok) add("C6-internal-link", slug, lang, i + 1, url);
        } else if (/^https?:\/\//.test(url)) {
          const key = `${slug}:${url}`;
          if (!extSeen.has(key) && extTasks.length < 150) { extSeen.add(key); extTasks.push({ slug, lang, line: i + 1, url }); }
        }
      }
    });
  }
}
await Promise.all(
  extTasks.map(async (t) => {
    try {
      const res = await fetch(t.url, { method: "GET", signal: AbortSignal.timeout(8000), redirect: "follow" });
      if (!res.ok) add("C6-ext-link", t.slug, t.lang, t.line, `${res.status} ${t.url}`);
    } catch (e) {
      add("C6-ext-link", t.slug, t.lang, t.line, `ERR ${e.name} ${t.url}`);
    }
  })
);

const counts = {};
for (const f of flags) counts[f.check] = (counts[f.check] || 0) + 1;
console.log(JSON.stringify({ slugs: slugs.length, files: files.length, extChecked: extTasks.length, counts, flags }, null, 1));