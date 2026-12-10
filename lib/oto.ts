import { sdb } from "@/lib/server-db";
import { FALLBACK_DELIVERY } from "@/lib/shipping";
import { saMobile } from "@/lib/tuwaiqpay";

/**
 * OTO (shipping): once an order is paid, it is created in the studio's OTO account so a carrier can
 * be chosen and the label printed there. Signs in with the account's refresh token
 * (OTO_REFRESH_TOKEN), the same way Borooa does. Server-only.
 */
const BASE = (process.env.OTO_BASE_URL || "https://api.tryoto.com/rest/v2").replace(/\/$/, "");
const refreshToken = () => (process.env.OTO_REFRESH_TOKEN || "").trim();
export const otoReady = () => !!refreshToken();

let cached: { token: string; until: number } | null = null;

async function token(fresh = false) {
  if (!fresh && cached && cached.until > Date.now()) return cached.token;
  const res = await fetch(`${BASE}/refreshToken`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken() }),
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  const t = body?.access_token || body?.accessToken;
  if (!res.ok || typeof t !== "string") throw new Error(`OTO sign-in failed (${res.status})`);
  cached = { token: t, until: Date.now() + (Number(body?.expires_in) || 3600) * 1000 - 60_000 };
  return t;
}

async function post(path: string, payload: unknown) {
  const send = async (t: string) =>
    fetch(`${BASE}/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
  let res = await send(await token());
  if (res.status === 401) res = await send(await token(true)); // token expired: sign in again once
  const body = await res.json().catch(() => null);
  // OTO can answer 200 with { success: false, otoErrorCode, otoErrorMessage }
  if (!res.ok || body?.success === false) {
    const msg = [body?.otoErrorCode, body?.otoErrorMessage || body?.message || body?.errorMsg].filter(Boolean).join(": ");
    throw new Error(`OTO ${path} failed (${res.status})${msg ? `: ${msg}` : ""}`);
  }
  return body;
}

type Order = {
  id: number; status: string; delivery: string; gift_wrap: boolean; subtotal: number; shipping: number; total: number; paid_at: string | null; oto_order_id?: string | null;
  customer: { first_name: string; last_name: string; email: string; phone: string };
  address: { street: string; district: string; city: string; postal_code: string; national_address: string };
  items: { slug: string; name_en: string; name_ar: string; price: number; qty: number }[];
};

const KG_PER_PIECE = 0.8; // a cup or mug with its packing
const parcelKg = (pieces: number) => Math.max(1, Math.round(pieces * KG_PER_PIECE * 10) / 10);
const ORIGIN_CITY = process.env.OTO_ORIGIN_CITY || "Dhahran"; // the studio
const OTO_VAT = 0.15;

type Option = { serviceType?: string; price?: number; maxFreeWeight?: number | null; extraWeightPerKg?: number | null; deliveryCompanyName?: string };
const quotes = new Map<string, { price: number; until: number }>();

/**
 * Live delivery price from the studio to a city: the cheapest door-to-door courier OTO offers
 * (lockers and pickup points left out, since the pieces are fragile), plus OTO's 15% VAT, rounded up
 * to a whole riyal.
 * Falls back to FALLBACK_DELIVERY when OTO can't be reached. Cached for 10 minutes.
 */
export async function deliveryPrice(city: string, pieces: number): Promise<number> {
  const kg = parcelKg(pieces);
  const key = `${city.toLowerCase()}|${kg}`;
  const hit = quotes.get(key);
  if (hit && hit.until > Date.now()) return hit.price;
  if (!otoReady() || !city) return FALLBACK_DELIVERY;
  try {
    const body = await post("checkOTODeliveryFee", {
      originCity: ORIGIN_CITY, destinationCity: city, originCountry: "SA", destinationCountry: "SA",
      weight: kg, length: 30, width: 25, height: 12,
    });
    const door = ((body?.deliveryCompany ?? []) as Option[]).filter((o) => o.serviceType === "express" && Number(o.price) > 0);
    const cost = (o: Option) => Number(o.price) + Math.max(0, Math.ceil(kg - Number(o.maxFreeWeight ?? kg))) * Number(o.extraWeightPerKg ?? 0);
    if (!door.length) throw new Error("no door-to-door courier");
    const price = Math.ceil(Math.min(...door.map(cost)) * (1 + OTO_VAT)); // OTO's prices are before VAT
    quotes.set(key, { price, until: Date.now() + 10 * 60_000 });
    return price;
  } catch (e) {
    console.error("oto: no live delivery price, using the fallback", { city, kg, error: e instanceof Error ? e.message : String(e) });
    return FALLBACK_DELIVERY;
  }
}

/** The order as OTO's createOrder expects it. The shipment itself is booked in the OTO dashboard. */
function payload(o: Order) {
  const pieces = o.items.reduce((n, i) => n + i.qty, 0);
  const a = o.address;
  return {
    orderId: `MC-${o.id}`,
    createShipment: false,
    storeName: "Measure Ceramics",
    payment_method: "paid",
    amount: Number(o.total),
    amount_due: 0,
    currency: "SAR",
    subtotal: Number(o.subtotal),
    shippingAmount: Number(o.shipping),
    packageCount: 1,
    packageWeight: parcelKg(pieces),
    boxWidth: 25, boxLength: 30, boxHeight: 12,
    ...(o.gift_wrap ? { shippingNotes: "Gift wrap / تغليف هدية" } : {}),
    customer: {
      name: `${o.customer.first_name} ${o.customer.last_name}`.trim(),
      email: o.customer.email || undefined,
      mobile: saMobile(o.customer.phone),
      address: [a.street, a.national_address].filter(Boolean).join(", "),
      district: a.district || undefined,
      city: a.city,
      country: "SA",
      postcode: a.postal_code || undefined,
      ...(a.national_address ? { shortAddressCode: a.national_address.replace(/\s/g, "").toUpperCase() } : {}),
    },
    items: o.items.map((i) => ({
      name: i.name_en || i.name_ar, sku: i.slug, price: Number(i.price), quantity: i.qty, rowTotal: Number(i.price) * i.qty,
    })),
    item_description: o.items.map((i) => `${i.name_ar || i.name_en} × ${i.qty}`).join("، "),
  };
}

export type OtoResult = { ok: true; otoOrderId: string; already?: boolean } | { ok: false; skipped?: string; error?: string };

/** Creates the order in OTO (once) and records the result on the order. Never throws. */
export async function sendToOto(orderId: number): Promise<OtoResult> {
  if (!otoReady()) return { ok: false, skipped: "not-configured" };
  let o: Order | undefined;
  try {
    [o] = await sdb<Order[]>(`orders?select=*&id=eq.${orderId}`);
  } catch (e) {
    console.error("oto: could not read order", orderId, e);
    return { ok: false, error: "db" };
  }
  if (!o) return { ok: false, skipped: "not-found" };
  if (o.oto_order_id) return { ok: true, otoOrderId: o.oto_order_id, already: true };
  if (o.delivery === "pickup") return { ok: false, skipped: "pickup" };
  if (o.status === "cancelled") return { ok: false, skipped: "cancelled" };

  const ref = `MC-${o.id}`;
  let result: OtoResult;
  try {
    await post("createOrder", payload(o));
    result = { ok: true, otoOrderId: ref };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // created by an earlier attempt: link it rather than fail
    result = /already|exist|duplicate/i.test(msg) ? { ok: true, otoOrderId: ref, already: true } : { ok: false, error: msg.slice(0, 300) };
  }
  console.info("oto:", result.ok ? "order created" : "failed", { order: o.id, ...result });
  await sdb(`orders?id=eq.${o.id}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(result.ok
      ? { oto_order_id: result.otoOrderId, oto_synced_at: new Date().toISOString(), oto_error: null }
      : { oto_error: result.error ?? null }),
  }).catch((e) => console.error("oto: could not save the result on the order", o!.id, e));
  return result;
}
