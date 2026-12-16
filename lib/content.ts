import type { ContentMap } from "./content-store";
import { SUPABASE_KEY, SUPABASE_URL } from "./supabase-config";

/**
 * The admin's edits to site text and images (table site_content), cached under the "catalog" tag
 * like the products, so a save shows straight away. Empty when the database can't be reached: the
 * site then shows its built-in wording.
 */
export async function getContent(): Promise<ContentMap> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/site_content?select=key,ar,en,image`, {
      headers: { apikey: SUPABASE_KEY },
      next: { revalidate: 60, tags: ["catalog"] },
    });
    if (!res.ok) return {};
    const rows = (await res.json()) as { key: string; ar: string | null; en: string | null; image: string | null }[];
    return Object.fromEntries(rows.map(({ key, ...r }) => [key, r]));
  } catch {
    return {};
  }
}
