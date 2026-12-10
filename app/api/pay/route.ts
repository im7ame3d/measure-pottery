import { NextResponse } from "next/server";
import { deliveryPrice } from "@/lib/oto";
import { sdb, serverDbReady } from "@/lib/server-db";
import { SITE_URL } from "@/lib/site";
import { createBill, saMobile, tuwaiqReady } from "@/lib/tuwaiqpay";

type Order = { id: number; status: string; total: number; subtotal: number; shipping: number; gift_wrap_fee: number; delivery: string; address: { city: string }; items: { qty: number }[]; lang: string | null; customer: { first_name: string; last_name: string; phone: string } };

/**
 * Starts payment for an order the buyer just placed: creates a Tuwaiq Pay bill for the order's
 * total (products and gift wrap from the database, delivery at OTO's live price) and returns the payment link. The buyer proves the order is
 * theirs with its private pay_token.
 */
export async function POST(req: Request) {
  if (!tuwaiqReady() || !serverDbReady()) return NextResponse.json({ ok: false, error: "not-configured" }, { status: 503 });
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!token || !/^[0-9a-f-]{36}$/i.test(token)) return NextResponse.json({ ok: false, error: "bad-request" }, { status: 400 });

  try {
    const [order] = await sdb<Order[]>(`orders?select=id,status,total,subtotal,shipping,gift_wrap_fee,delivery,address,items,lang,customer&pay_token=eq.${token}`);
    if (!order) return NextResponse.json({ ok: false, error: "not-found" }, { status: 404 });
    if (order.status !== "pending_payment") return NextResponse.json({ ok: false, error: "not-payable" }, { status: 409 });

    // delivery is charged at OTO's live price (the same one checkout showed); the order is updated to match the bill
    const pieces = order.items.reduce((n, i) => n + Number(i.qty), 0);
    const shipping = await deliveryPrice(order.address.city, pieces); // every order is delivered (no studio pickup)
    const total = Math.round((Number(order.subtotal) + Number(order.gift_wrap_fee || 0) + shipping) * 100) / 100;
    if (shipping !== Number(order.shipping) || total !== Number(order.total) || order.delivery !== "standard") {
      await sdb(`orders?id=eq.${order.id}`, { method: "PATCH", body: JSON.stringify({ shipping, total, delivery: "standard" }) });
    }
    order.total = total;

    const en = order.lang === "en";
    const bill = await createBill({
      amount: Number(order.total),
      description: `Measure Ceramics — ${en ? "Order" : "طلب"} #${order.id}`,
      customerName: `${order.customer.first_name} ${order.customer.last_name}`.trim(),
      customerMobilePhone: saMobile(order.customer.phone),
      redirectUrl: `${SITE_URL}${en ? "/en" : ""}/checkout/result?t=${token}`,
      english: en,
    });
    // keep the latest bill against the order so the webhook can match it
    await sdb(`orders?id=eq.${order.id}`, {
      method: "PATCH",
      body: JSON.stringify({ bill_id: bill.billId, transaction_id: bill.transactionId, payment_link: bill.link }),
    });
    return NextResponse.json({ ok: true, link: bill.link });
  } catch (err) {
    console.error("pay: could not start payment", err);
    return NextResponse.json({ ok: false, error: "upstream" }, { status: 502 });
  }
}
