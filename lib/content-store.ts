/**
 * Site text and images edited in the admin (table site_content), applied on top of the wording in
 * the code. A text is keyed by its original English + Arabic wording, so the pages need no ids; an
 * image by its original path ("img:/img/story-table.jpg"). Filled once per render by the layouts.
 */
export type ContentRow = { ar?: string | null; en?: string | null; image?: string | null };
export type ContentMap = Record<string, ContentRow>;

let store: ContentMap = {};
export const setContent = (m: ContentMap) => { store = m; };
export const contentEntry = (key: string): ContentRow | undefined => store[key];

/** FNV-1a of the original wording (the same function is in scripts/content-manifest.mjs). */
export function textKey(en: string, ar: string) {
  let h = 0x811c9dc5;
  const s = `${en}\u0001${ar}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `t${h.toString(16).padStart(8, "0")}`;
}

/** A site image, or the one the admin swapped in for it. */
export const pic = (src: string) => store[`img:${src}`]?.image || src;

/** Applies one edit in the browser straight away (the on-page editor), before the server sends it back. */
export const patchContent = (key: string, row: ContentRow | null) => {
  const next = { ...store };
  if (row) next[key] = row; else delete next[key];
  store = next;
};
