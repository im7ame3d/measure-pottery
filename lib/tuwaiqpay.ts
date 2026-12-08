/**
 * Tuwaiq Pay client (server only). Credentials come from Vercel environment variables:
 *   TUWAIQPAY_USERNAME   the merchant account's mobile (+9665…) or email
 *   TUWAIQPAY_PASSWORD   the merchant account's password
 *   TUWAIQPAY_BASE_URL   optional, defaults to production (https://onboarding-prod.tuwaiqpay.com.sa)
 */
const BASE = process.env.TUWAIQPAY_BASE_URL || "https://onboarding-prod.tuwaiqpay.com.sa";
const RAW_USER = (process.env.TUWAIQPAY_USERNAME || "").trim();
const PASS = process.env.TUWAIQPAY_PASSWORD || "";
const IS_EMAIL = RAW_USER.includes("@");

export const tuwaiqReady = () => RAW_USER.length > 0 && PASS.length > 0;

let cached: { token: string; at: number } | null = null;

async function token(force = false): Promise<string> {
  if (!force && cached && Date.now() - cached.at < 20 * 60_000) return cached.token;
  const res = await fetch(`${BASE}/api/v1/auth/authenticate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Language": "en" },
    // a mobile username must be in +9665… form, whatever way it was typed into the setting
    body: JSON.stringify({ username: IS_EMAIL ? RAW_USER.toLowerCase() : saMobile(RAW_USER), userNameType: IS_EMAIL ? "EMAIL" : "MOBILE", password: PASS }),
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  const t = body?.data?.access_token as string | undefined;
  if (!res.ok || !t) throw new Error(`Tuwaiq Pay sign-in failed (${res.status}, ${IS_EMAIL ? "email" : `mobile ending ${saMobile(RAW_USER).slice(-3)}`}): ${body?.message ?? ""}`);
  cached = { token: t, at: Date.now() };
  return t;
}

/** "0551234567" / "551234567" / "+966 55 123 4567" → "+966551234567" */
export const saMobile = (raw: string) => {
  const d = raw.replace(/\D/g, "");
  if (d.startsWith("966")) return `+${d}`;
  if (d.startsWith("05")) return `+966${d.slice(1)}`;
  if (d.startsWith("5") && d.length === 9) return `+966${d}`;
  return `+${d}`;
};

export type Bill = { link: string; transactionId: string; merchantTransactionId: string; billId: number; expireDate: string; amount: number };

export async function createBill(input: { amount: number; description: string; customerName: string; customerMobilePhone: string; redirectUrl: string; english: boolean }): Promise<Bill> {
  const send = async (t: string) =>
    fetch(`${BASE}/api/v1/integration/bills`, {
      method: "POST",
      headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json", "X-Language": input.english ? "en" : "ar" },
      body: JSON.stringify({
        amount: Math.round(input.amount * 100) / 100,
        supportedPaymentMethods: ["MADA", "VISA", "MASTER"],
        description: input.description.slice(0, 255),
        customerName: input.customerName.slice(0, 100),
        customerMobilePhone: input.customerMobilePhone,
        includeVat: false,
        continueWithMaxCharge: false,
        english: input.english,
        redirectUrl: input.redirectUrl,
      }),
      cache: "no-store",
    });
  let res = await send(await token());
  if (res.status === 401) res = await send(await token(true)); // token expired: sign in again once
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.data?.link) throw new Error(`Tuwaiq Pay bill failed (${res.status}): ${body?.message ?? ""} ${(body?.errors ?? []).join("; ")}`);
  return body.data as Bill;
}
