import { NextResponse } from "next/server";
import { sendToOto } from "@/lib/oto";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase-config";

/** Admin dashboard: send one order to OTO by hand (or again after a failure). Signed-in admins only. */
export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ ok: false }, { status: 401 });
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_admin`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: "{}",
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok || (await res.json()) !== true) return NextResponse.json({ ok: false }, { status: 403 });

  const { id } = (await req.json().catch(() => ({}))) as { id?: number };
  if (!Number.isInteger(id)) return NextResponse.json({ ok: false, error: "bad-request" }, { status: 400 });
  return NextResponse.json(await sendToOto(id!));
}
