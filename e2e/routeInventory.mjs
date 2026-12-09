// e2e/routeInventory.mjs — 页面路由清单（全站审计共用：a11y / i18n EN 等规格）
// 事实源：pages/ 目录树（跳过 api/ 与 _app/_document/404/500）；动态段取具体样例（单一事实源 lib）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOK_CATALOG } from "../lib/stripe.js";
import { DEFAULT_UNIVERSE } from "../lib/signalApi.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export function routeList() {
  const out = [];
  const walk = (dir, base) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "api") continue;
        walk(p, `${base}/${ent.name}`);
      } else if (ent.name.endsWith(".js")) {
        const name = ent.name.replace(/\.js$/, "");
        if (["_app", "_document", "404", "500"].includes(name)) continue;
        if (name === "index") out.push(base === "" ? "/" : base);
        else out.push(`${base}/${name}`);
      }
    }
  };
  walk(path.join(ROOT, "pages"), "");
  const stratSrc = fs.readFileSync(path.join(ROOT, "pages/strategies.js"), "utf8");
  const stratId = (stratSrc.match(/\/strategies\/([A-Za-z0-9_-]+)/) || [])[1] || "momentum";
  const SAMPLES = {
    "/ebooks/[slug]": `/ebooks/${BOOK_CATALOG[0].slug}`,
    "/signals/[ticker]": `/signals/${DEFAULT_UNIVERSE[0].ticker}`,
    "/strategies/[id]": `/strategies/${stratId}`,
  };
  return [...new Set(out.map((r) => SAMPLES[r] || r))].sort();
}