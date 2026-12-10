import { NextResponse } from "next/server";
import { deliveryPrice } from "@/lib/oto";

/** Checkout asks here for the live delivery price to a city; /api/pay charges the same price. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const city = (u.searchParams.get("city") ?? "").slice(0, 60);
  const pieces = Math.min(60, Math.max(1, Math.trunc(Number(u.searchParams.get("pieces")) || 1)));
  return NextResponse.json({ price: await deliveryPrice(city, pieces) }, { headers: { "Cache-Control": "public, s-maxage=600" } });
}
