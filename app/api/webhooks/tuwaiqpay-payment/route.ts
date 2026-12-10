import { timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { sendToOto } from "@/lib/oto";
import { sdb, serverDbReady } from "@/lib/server-db";

/**
 * Tuwaiq Pay payment webhook: https://measure-ceramics.com/api/webhooks/tuwaiqpay-payment
 * Sent once a bill is paid. Verified with the shared secret in the x-signature header
 * (TUWAIQPAY_WEBHOOK_SECRET, header name overridable with TUWAIQPAY_WEBHOOK_HEADER), matched to the
 * order, checked against the order's total, and recorded once (repeat deliveries are ignored).
 * Every call is logged in payment_events.
 */
const SECRET = process.env.TUWAIQPAY_WEBHOOK_SECRET || "";
const HEADER = (process.env.TUWAIQPAY_WEBHOOK_HEADER || "x-signature").toLowerCase();

type Order = { id: number; status: string; total: number; paid_at: string | null; bill_id: number | null; transaction_id: string | null };
type Details = {
  transactionId?: string; transactionStatus?: string; paymentDate?: unknown;
  bill?: { id?: number; status?: string; amount?: number; description?: string; transactionId?: string };
};

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

async function log(result: string, td: Details | undefined, orderId: number | null, payload: unknown) {
  console.info(`tuwaiqpay webhook: ${result}`, { order: orderId, transactionId: td?.transactionId ?? null, bill: td?.bill?.id ?? null, amount: td?.bill?.amount ?? null });
  await sdb("payment_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ result, transaction_id: td?.transactionId ?? null, order_id: orderId, payload }),
  }).catch((e) => console.error("tuwaiqpay webhook: log failed", e));
}

export async function POST(req: Request) {
  // every call shows up in the Vercel runtime logs (never the secret itself)
  if (!SECRET) { console.error("tuwaiqpay webhook: TUWAIQPAY_WEBHOOK_SECRET is not set"); return NextResponse.json({ ok: false, error: "not-configured" }, { status: 503 }); }
  const sig = (req.headers.get(HEADER) ?? "").trim();
  if (!sig || !same(sig, SECRET)) {
    console.warn(`tuwaiqpay webhook: rejected, ${sig ? "wrong" : "missing"} ${HEADER} header`, { headers: [...req.headers.keys()] });
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  // signature is valid; without database access we can't record it, so ask Tuwaiq Pay to retry
  if (!serverDbReady()) { console.error("tuwaiqpay webhook: SUPABASE_SECRET_KEY is not set"); return NextResponse.json({ ok: false, error: "not-configured" }, { status: 503 }); }

  const payload = await req.json().catch(() => null);
  const td: Details | undefined = payload?.transactionDetails;
  if (td && !td.transactionId && td.bill?.transactionId) td.transactionId = td.bill.transactionId;
  if (!td?.transactionId) { await log("malformed", td, null, payload); return NextResponse.json({ ok: false }, { status: 400 }); }

  let orderId: number | null = null;
  try {
    // match by the transaction we stored when creating the bill, then by bill id, then by the order number in the description
    const byTx = await sdb<Order[]>(`orders?select=id,status,total,paid_at,bill_id,transaction_id&transaction_id=eq.${encodeURIComponent(td.transactionId)}`);
    let order = byTx[0];
    if (!order && td.bill?.id) order = (await sdb<Order[]>(`orders?select=id,status,total,paid_at,bill_id,transaction_id&bill_id=eq.${Number(td.bill.id)}`))[0];
    const num = td.bill?.description?.match(/#(\d+)/)?.[1];
    if (!order && num) order = (await sdb<Order[]>(`orders?select=id,status,total,paid_at,bill_id,transaction_id&id=eq.${Number(num)}`))[0];
    if (!order) { await log("no-matching-order", td, null, payload); return NextResponse.json({ ok: true }); }
    orderId = order.id;

    if (order.paid_at) { await log("duplicate", td, order.id, payload); return NextResponse.json({ ok: true }); }

    // Tuwaiq only notifies successful payments. The docs say the bill is PAID, but live ones arrive as
    // APPROVED, so either a paid bill or a PENDING_SETTLEMENT / SETTLED transaction counts
    const billStatus = String(td.bill?.status ?? "").toUpperCase(), txStatus = String(td.transactionStatus ?? "").toUpperCase();
    const okStatus = ["PAID", "APPROVED"].includes(billStatus) || ["PENDING_SETTLEMENT", "SETTLED"].includes(txStatus);
    const amount = Number(td.bill?.amount);
    if (!okStatus || !(Math.abs(amount - Number(order.total)) < 0.01)) {
      await log(!okStatus ? `not-paid:${td.bill?.status}/${td.transactionStatus}` : `amount-mismatch:${amount}≠${order.total}`, td, order.id, payload);
      return NextResponse.json({ ok: true });
    }

    await sdb(`orders?id=eq.${order.id}&paid_at=is.null`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        paid_at: new Date().toISOString(), // when the confirmation arrived; Tuwaiq's paymentDate format varies
        paid_amount: amount,
        transaction_id: td.transactionId,
        bill_id: td.bill?.id ?? order.bill_id,
        ...(order.status === "pending_payment" ? { status: "paid" } : {}),
      }),
    });
    await log("paid", td, order.id, payload);
    after(() => sendToOto(order.id)); // book the shipment in OTO after answering Tuwaiq (it wants a reply within 5 seconds)
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("tuwaiqpay webhook: failed", err, { paymentDate: td.paymentDate });
    await log(`error:${err instanceof Error ? err.message : String(err)}`.slice(0, 200), td, orderId, payload); // keeps the payload so the order can be fixed by hand
    return NextResponse.json({ ok: false }, { status: 500 }); // Tuwaiq Pay retries on non-2xx
  }
}
