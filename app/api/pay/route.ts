import { NextResponse } from "next/server";
import { sdb, serverDbReady } from "@/lib/server-db";
import { SITE_URL } from "@/lib/site";
import { createBill, saMobile, tuwaiqReady } from "@/lib/tuwaiqpay";

type Order = { id: number; status: string; total: number; subtotal: number; shipping: number; gift_wrap_fee: number; lang: string | null; customer: { first_name: string; last_name: string; phone: string } };

/**
 * Starts payment for an order the buyer just placed: creates a Tuwaiq Pay bill for the order's
 * total (as calculated by the database) and returns the payment link. The buyer proves the order is
 * theirs with its private pay_token.
 */
export async function POST(req: Request) {
  if (!tuwaiqReady() || !serverDbReady()) return NextResponse.json({ ok: false, error: "not-configured" }, { status: 503 });
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!token || !/^[0-9a-f-]{36}$/i.test(token)) return NextResponse.json({ ok: false, error: "bad-request" }, { status: 400 });

  try {
    const [order] = await sdb<Order[]>(`orders?select=id,status,total,subtotal,shipping,gift_wrap_fee,lang,customer&pay_token=eq.${token}`);
    if (!order) return NextResponse.json({ ok: false, error: "not-found" }, { status: 404 });
    if (order.status !== "pending_payment") return NextResponse.json({ ok: false, error: "not-payable" }, { status: 409 });

    // delivery is free: drop any delivery fee the database added, so the bill and the order agree
    if (Number(order.shipping) > 0) {
      order.total = Number(order.subtotal) + Number(order.gift_wrap_fee || 0);
      await sdb(`orders?id=eq.${order.id}`, { method: "PATCH", body: JSON.stringify({ shipping: 0, total: order.total }) });
    }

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
