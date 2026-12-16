"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { admin } from "@/lib/admin";

const NAV = [
  { href: "/admin", label: "نظرة عامة" },
  { href: "/admin/orders", label: "الطلبات" },
  { href: "/admin/enquiries", label: "طلبات الأعمال" },
  { href: "/admin/products", label: "المنتجات" },
  { href: "/admin/projects", label: "أعمالنا" },
];

/** Signs the admin in, checks they're on the admin list, and frames every dashboard page. */
export default function AdminShell({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [isAdmin, setIsAdmin] = useState<boolean | undefined>(undefined);
  // Opened from a password-reset email: ask for the new password before anything else.
  const [recovering, setRecovering] = useState(false);
  const [linkError, setLinkError] = useState(false);

  useEffect(() => {
    const hash = location.hash;
    if (/type=recovery/.test(hash)) setRecovering(true);
    if (/error_code=/.test(hash)) { setLinkError(true); history.replaceState(null, "", location.pathname); }
    const sb = admin();
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((e, s) => { setSession(s); if (e === "PASSWORD_RECOVERY") setRecovering(true); });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session) { setIsAdmin(undefined); return; }
    admin().rpc("is_admin").then(({ data }) => setIsAdmin(data === true));
  }, [session]);

  if (session === undefined || (session && isAdmin === undefined)) return <div className="adm-center"><p className="muted">جارٍ التحميل…</p></div>;
  if (!session) return <Login linkError={linkError} />;
  if (recovering) return <NewPassword done={() => { history.replaceState(null, "", location.pathname); setRecovering(false); }} />;
  if (!isAdmin)
    return (
      <div className="adm-center">
        <div className="adm-card adm-narrow">
          <h1 className="adm-h1">لا تملك صلاحية الدخول</h1>
          <p className="muted">الحساب <b dir="ltr">{session.user.email}</b> غير مضاف كمسؤول، أو لم يتم تأكيد البريد بعد.</p>
          <button className="btn secondary" onClick={() => admin().auth.signOut()}>تسجيل الخروج</button>
        </div>
      </div>
    );

  return (
    <div className="adm">
      <aside className="adm-side">
        <Link href="/admin" className="adm-brand"><img src="/logo/logo.svg" alt="Measure Ceramics" /></Link>
        <nav>
          {NAV.map((n) => {
            const on = n.href === "/admin" ? path === "/admin" : path.startsWith(n.href);
            return <Link key={n.href} href={n.href} className={on ? "on" : undefined}>{n.label}</Link>;
          })}
        </nav>
        <div className="adm-side-foot">
          <a href="/?edit" target="_blank" rel="noreferrer">تعديل الموقع ↗</a>
          <a href="/" target="_blank" rel="noreferrer">عرض الموقع ↗</a>
          <span className="muted" dir="ltr">{session.user.email}</span>
          <button className="adm-link" onClick={() => admin().auth.signOut()}>تسجيل الخروج</button>
        </div>
      </aside>
      <main className="adm-main">
        <header className="adm-head"><h1 className="adm-h1">{title}</h1>{actions && <div className="adm-actions">{actions}</div>}</header>
        {children}
      </main>
    </div>
  );
}

function NewPassword({ done }: { done: () => void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== again) { setErr("كلمتا المرور غير متطابقتين."); return; }
    setBusy(true); setErr("");
    const { error } = await admin().auth.updateUser({ password });
    setBusy(false);
    if (error) setErr(error.message.includes("different") ? "اختر كلمة مرور غير القديمة." : "ما قدرنا نحفظ كلمة المرور، جرّب مرة ثانية.");
    else done();
  }

  return (
    <div className="adm-center">
      <form className="adm-card adm-narrow" onSubmit={submit}>
        <img src="/logo/logo.svg" alt="Measure Ceramics" className="adm-login-logo" />
        <h1 className="adm-h1">كلمة مرور جديدة</h1>
        <label className="adm-field"><span>كلمة المرور الجديدة</span><input className="input" type="password" dir="ltr" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" autoFocus /></label>
        <label className="adm-field"><span>أعد كتابتها</span><input className="input" type="password" dir="ltr" required minLength={8} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></label>
        {err && <p className="adm-err">{err}</p>}
        <button className="btn primary" disabled={busy}>{busy ? "…" : "حفظ"}</button>
      </form>
    </div>
  );
}

function Login({ linkError }: { linkError: boolean }) {
  const [mode, setMode] = useState<"in" | "up" | "reset">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(linkError ? { ok: false, text: "انتهت صلاحية الرابط. اطلب رابطاً جديداً." } : null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const sb = admin();
    if (mode === "reset") {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/admin` });
      setMsg(error ? { ok: false, text: error.message.includes("rate") ? "طلبت رابطاً قبل قليل. انتظر دقائق ثم جرّب مرة ثانية." : "ما قدرنا نرسل الرابط، جرّب مرة ثانية." } : { ok: true, text: "إذا كان البريد مسجّلاً، وصلك رابط لتعيين كلمة مرور جديدة." });
    } else if (mode === "in") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) setMsg({ ok: false, text: error.message.includes("confirm") ? "لم يتم تأكيد البريد بعد. افتح رسالة التأكيد في بريدك." : "البريد أو كلمة المرور غير صحيحة." });
      else { location.reload(); return; } // reload so the page loads its data as the signed-in admin
    } else {
      const { error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/admin` } });
      setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "أرسلنا رسالة تأكيد إلى بريدك. افتحها ثم سجّل الدخول هنا." });
    }
    setBusy(false);
  }

  return (
    <div className="adm-center">
      <form className="adm-card adm-narrow" onSubmit={submit}>
        <img src="/logo/logo.svg" alt="Measure Ceramics" className="adm-login-logo" />
        <h1 className="adm-h1">{mode === "in" ? "تسجيل الدخول" : mode === "reset" ? "نسيت كلمة المرور" : "إنشاء حساب المسؤول"}</h1>
        <label className="adm-field"><span>البريد الإلكتروني</span><input className="input" type="email" dir="ltr" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        {mode !== "reset" && <label className="adm-field"><span>كلمة المرور</span><input className="input" type="password" dir="ltr" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "in" ? "current-password" : "new-password"} /></label>}
        {msg && <p className={msg.ok ? "adm-ok" : "adm-err"}>{msg.text}</p>}
        <button className="btn primary" disabled={busy}>{busy ? "…" : mode === "in" ? "دخول" : mode === "reset" ? "أرسل الرابط" : "إنشاء الحساب"}</button>
        {mode === "in" && <button type="button" className="adm-link" onClick={() => { setMode("reset"); setMsg(null); }}>نسيت كلمة المرور؟</button>}
        <button type="button" className="adm-link" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(null); }}>
          {mode === "in" ? "أول مرة؟ أنشئ حسابك" : "رجوع لتسجيل الدخول"}
        </button>
      </form>
    </div>
  );
}
