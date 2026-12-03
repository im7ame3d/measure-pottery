"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useCart } from "@/components/Cart";
import { Logo } from "@/components/Chrome";
import { useLang } from "@/components/Lang";
import { href, num, tr } from "@/lib/i18n";
import { CONTACT } from "@/lib/shipping";
import { rpc } from "@/lib/supabase-config";

type Status = { id: number; status: string; paid: boolean } | null;

/**
 * Where Tuwaiq Pay sends the buyer back after paying. The redirect alone doesn't prove payment, so
 * this page waits for the payment webhook to mark the order paid, and switches to the thank-you
 * message as soon as it does, even after showing "not received yet".
 */
function Result() {
  const lang = useLang();
  const t = tr(lang);
  const token = useSearchParams().get("t") ?? "";
  const { clear } = useCart();
  const [s, setS] = useState<Status | undefined>(undefined);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(token)) { setS(null); return; }
    let tries = 0;
    let stop = false;
    const check = async () => {
      try {
        const r = await rpc<Status>("order_payment_status", { p_token: token });
        if (stop) return;
        setS(r);
        if (r?.paid) { clear(); return; }
      } catch {}
      // every 2.5s for the first minute, then every 10s for another 10 minutes in case the confirmation is slow
      tries++;
      if (tries === 24) setGaveUp(true);
      if (tries < 84) setTimeout(check, tries < 24 ? 2500 : 10000);
    };
    check();
    return () => { stop = true; };
  }, [token, clear]);

  const order = s ? "#" + num(s.id, lang).replace(/[,٬]/g, "") : "";
  return (
    <>
      <header className="wrap checkout-head"><Logo /></header>
      <main className="wrap" style={{ padding: "120px 0", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
        {s === undefined || (s && !s.paid && !gaveUp) ? (
          <>
            {order && <div className="eyebrow">{t("Order", "الطلب")} {order}</div>}
            <h1>{t("Confirming your payment…", "نتأكد من الدفع…")}</h1>
            <p className="lead" style={{ maxWidth: 520 }}>{t("This takes a few seconds. Please keep this page open.", "تأخذ ثوانٍ قليلة، خلّ الصفحة مفتوحة.")}</p>
          </>
        ) : s?.paid ? (
          <>
            <div className="eyebrow">{t("Order", "الطلب")} {order}</div>
            <h1>{t("Thank you — your payment went through.", "شكراً لك — وصلتنا دفعتك.")}</h1>
            <p className="lead" style={{ maxWidth: 520 }}>{t("We'll pack your order by hand and message you on WhatsApp when it ships.", "نغلّف طلبك بأيدينا، ونراسلك على واتساب عند شحنه.")}</p>
            <Link className="btn primary" href={href(lang, "/shop")}>{t("Keep shopping", "متابعة التسوق")}</Link>
          </>
        ) : (
          <>
            {order && <div className="eyebrow">{t("Order", "الطلب")} {order}</div>}
            <h1>{t("We haven't received the payment confirmation yet.", "ما وصلنا تأكيد الدفع للحين.")}</h1>
            <p className="lead" style={{ maxWidth: 560 }}>{t(
              <>If you paid, we'll confirm your order shortly. For anything else, message us on WhatsApp <a href={CONTACT.whatsapp} dir="ltr">{CONTACT.phone}</a>.</>,
              <>إذا دفعت، نأكد طلبك خلال وقت قصير. ولأي استفسار راسلنا على واتساب <a href={CONTACT.whatsapp} dir="ltr">{CONTACT.phone}</a>.</>,
            )}</p>
            <Link className="btn secondary" href={href(lang, "/")}>{t("Back to home", "العودة للرئيسية")}</Link>
          </>
        )}
      </main>
    </>
  );
}

export default function CheckoutResult() {
  return <Suspense fallback={null}><Result /></Suspense>;
}
