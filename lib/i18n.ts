import { contentEntry, textKey } from "./content-store";

export type Lang = "en" | "ar";

/** The wording for the active language, or the admin's edit of it (lists are matched line by line). */
function pick(lang: Lang, en: unknown, ar: unknown): unknown {
  if (typeof en === "string" && typeof ar === "string") {
    const edit = contentEntry(textKey(en, ar));
    const v = lang === "ar" ? edit?.ar : edit?.en;
    return v || (lang === "ar" ? ar : en);
  }
  if (Array.isArray(en) && Array.isArray(ar) && en.length === ar.length) return (lang === "ar" ? ar : en).map((_, i) => pick(lang, en[i], ar[i]));
  return lang === "ar" ? ar : en;
}

/** Returns a picker: t("English", "عربي") gives the string for the active language. */
export const tr = (lang: Lang) => <A, B>(en: A, ar: B): A | B => pick(lang, en, ar) as A | B;

/** Arabic is the default language at the root; English lives under /en. */
export const href = (lang: Lang, path: string) => (lang === "en" ? (path === "/" ? "/en" : `/en${path}`) : path);

/** The same page in the other language. */
export const switchHref = (lang: Lang, pathname: string) =>
  lang === "en" ? pathname.replace(/^\/en(?=\/|$)/, "") || "/" : pathname === "/" ? "/en" : `/en${pathname}`;

/** Numbers in Arabic-Indic digits on the Arabic site. */
export const num = (n: number, lang: Lang) => (lang === "ar" ? n.toLocaleString("ar-SA", { useGrouping: false }) : n.toLocaleString("en-US"));
