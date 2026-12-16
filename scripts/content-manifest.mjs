// Lists every editable text on the site for the admin's «محتوى الموقع» page: each t("English", "عربي")
// call, each line of a t([...], [...]) list (nested too), and each { en: "…", ar: "…" } pair in views/
// and components/. Wording passed to t() as JSX isn't listed.
// Writes lib/content-manifest.json. Runs before every build.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function textKey(en, ar) { // same as lib/content-store.ts
  let h = 0x811c9dc5;
  const s = `${en}\u0001${ar}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `t${h.toString(16).padStart(8, "0")}`;
}
const str = String.raw`"(?:[^"\\\n]|\\.)*"`;
const unq = (s) => JSON.parse(s.replace(/\\'/g, "'"));
const PAIRS = [
  new RegExp(String.raw`(?<![\w.])t\(\s*(${str})\s*,\s*(${str})\s*\)`, "g"), // t("English", "عربي")
  new RegExp(String.raw`\ben:\s*(${str})\s*,\s*ar:\s*(${str})`, "g"), // { en: "…", ar: "…" }
];

/** The bracketed literal starting at i (strings respected), or null. */
function bracketed(src, i) {
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (ch === '"') { j++; while (j < src.length && src[j] !== '"') { if (src[j] === "\\") j++; j++; } continue; }
    if (ch === "[") depth++;
    else if (ch === "]" && --depth === 0) return src.slice(i, j + 1);
  }
  return null;
}
const parseList = (lit) => { try { return JSON.parse(lit.replace(/\\'/g, "'").replace(/,(\s*\])/g, "$1")); } catch { return null; } };

/** t([...], [...]) lists, nested or not: each English/Arabic leaf pair is its own text. */
function* listPairs(src) {
  for (const m of src.matchAll(/(?<![\w.])t\(\s*\[/g)) {
    const a = bracketed(src, m.index + m[0].length - 1);
    if (!a) continue;
    const rest = src.slice(m.index + m[0].length - 1 + a.length);
    const comma = rest.match(/^\s*,\s*\[/);
    if (!comma) continue;
    const b = bracketed(rest, comma[0].length - 1);
    const en = a && parseList(a), ar = b && parseList(b);
    if (!en || !ar) continue;
    const walk = function* (x, y) {
      if (typeof x === "string" && typeof y === "string") yield [x, y];
      else if (Array.isArray(x) && Array.isArray(y) && x.length === y.length) for (let i = 0; i < x.length; i++) yield* walk(x[i], y[i]);
    };
    yield* walk(en, ar);
  }
}

const GROUPS = {
  Home: "الرئيسية", Story: "قصتنا", Portfolio: "أعمالنا", Shop: "المتجر", ShopGrid: "المتجر", Product: "صفحة المنتج", BuyBox: "صفحة المنتج",
  Contact: "تواصل معنا", Checkout: "إتمام الطلب", CheckoutResult: "إتمام الطلب", Cart: "السلة", AddToCart: "صفحة المنتج",
  Chrome: "الهيدر والفوتر", FloatingWhatsApp: "الهيدر والفوتر", Enquiry: "نموذج طلبات الأعمال", Sent: "نموذج طلبات الأعمال",
  Returns: "سياسة الاستبدال والاسترجاع", Privacy: "سياسة الخصوصية", Terms: "الشروط والأحكام",
};
const items = new Map();
for (const dir of ["views", "components"]) {
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".tsx")).sort()) {
    const src = readFileSync(join(dir, f), "utf8");
    const name = f.replace(/\.tsx$/, "");
    const group = GROUPS[name] ?? "أخرى";
    const pairs = [...PAIRS.flatMap((re) => [...src.matchAll(re)].map((m) => { try { return [unq(m[1]), unq(m[2])]; } catch { return null; } })), ...listPairs(src)];
    for (const pair of pairs) {
      if (!pair) continue;
      const [en, ar] = pair;
      // leave out what isn't wording: identical values (image names) and numbers
      if (en === ar || (!en.trim() && !ar.trim()) || /^[\d٠-٩\s.,%°]+$/.test(en + ar)) continue;
      const key = textKey(en, ar);
      if (!items.has(key)) items.set(key, { key, group, en, ar });
    }
  }
}
const ORDER = ["الرئيسية", "قصتنا", "أعمالنا", "المتجر", "صفحة المنتج", "السلة", "إتمام الطلب", "تواصل معنا", "نموذج طلبات الأعمال", "الهيدر والفوتر", "سياسة الاستبدال والاسترجاع", "سياسة الخصوصية", "الشروط والأحكام", "أخرى"];
const out = [...items.values()].sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group));
writeFileSync("lib/content-manifest.json", JSON.stringify(out, null, 1) + "\n");
console.log(`content manifest: ${out.length} texts`);
