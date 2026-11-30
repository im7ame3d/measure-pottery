import { SUPABASE_URL } from "./supabase-config";

/**
 * Privileged database access for server routes only (payments). Uses the project's secret key from the
 * SUPABASE_SECRET_KEY environment variable on Vercel; it is never sent to the browser.
 */
const KEY = process.env.SUPABASE_SECRET_KEY || "";
export const serverDbReady = () => KEY.length > 0;

export async function sdb<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { apikey: KEY, "Content-Type": "application/json", Prefer: "return=representation" };
  if (KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${KEY}`; // legacy service_role JWT
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) }, cache: "no-store" });
  if (!res.ok) throw new Error(`db ${init.method ?? "GET"} ${path.split("?")[0]} failed (${res.status}): ${await res.text()}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}
