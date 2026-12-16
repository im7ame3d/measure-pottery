"use client";

import { useEffect, useMemo, useState } from "react";
import AdminShell from "@/components/admin/AdminShell";
import { UploadButton } from "@/components/admin/Fields";
import { admin, refreshSite } from "@/lib/admin";
import MANIFEST from "@/lib/content-manifest.json";
import { SITE_IMAGES } from "@/lib/site-images";

type Edit = { key: string; ar: string | null; en: string | null; image: string | null };
type Text = { key: string; group: string; en: string; ar: string };
const TEXTS = MANIFEST as Text[];
const GROUPS = [...new Set(TEXTS.map((t) => t.group))];

/** Site text and images: every wording on the site in Arabic and English, and the site's photos, logos and video. */
export default function Content() {
  const [edits, setEdits] = useState<Record<string, Edit> | null>(null);
  const [tab, setTab] = useState<"text" | "images">("text");
  const [group, setGroup] = useState(GROUPS[0]);
  const [q, setQ] = useState("");

  const load = () =>
    admin().from("site_content").select("key,ar,en,image").then(({ data, error }) => {
      if (error) alert("تعذّر التحميل: " + error.message);
      setEdits(Object.fromEntries(((data as Edit[]) ?? []).map((e) => [e.key, e])));
    });
  useEffect(() => { load(); }, []);

  /** Saves a row, or deletes it when nothing differs from the original any more. */
  async function save(key: string, patch: Partial<Edit>) {
    const next = { key, ar: null, en: null, image: null, ...edits?.[key], ...patch };
    const empty = !next.ar && !next.en && !next.image;
    const { error } = empty
      ? await admin().from("site_content").delete().eq("key", key)
      : await admin().from("site_content").upsert(next);
    if (error) { alert("تعذّر الحفظ: " + error.message); return false; }
    setEdits((all) => { const c = { ...all }; if (empty) delete c[key]; else c[key] = next; return c; });
    refreshSite();
    return true;
  }

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s
      ? TEXTS.filter((t) => [t.ar, t.en, edits?.[t.key]?.ar ?? "", edits?.[t.key]?.en ?? ""].some((v) => v.toLowerCase().includes(s)))
      : TEXTS.filter((t) => t.group === group);
  }, [q, group, edits]);

  return (
    <AdminShell title="محتوى الموقع" actions={
      <div className="adm-actions">
        <button className={`btn ${tab === "text" ? "primary" : "secondary"}`} onClick={() => setTab("text")}>النصوص</button>
        <button className={`btn ${tab === "images" ? "primary" : "secondary"}`} onClick={() => setTab("images")}>الصور</button>
      </div>
    }>
      {edits === null ? <p className="muted">جارٍ التحميل…</p> : tab === "text" ? (
        <div className="adm-stack">
          <div className="adm-grid2">
            <label className="adm-field"><span>الصفحة</span>
              <select className="input" value={group} onChange={(e) => { setGroup(e.target.value); setQ(""); }} disabled={!!q.trim()}>
                {GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            <label className="adm-field"><span>بحث في كل النصوص</span>
              <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>
          {shown.length === 0 && <div className="adm-card"><p className="muted">لا توجد نصوص مطابقة.</p></div>}
          {shown.map((t) => <TextRow key={t.key} text={t} edit={edits[t.key]} showGroup={!!q.trim()} onSave={(p) => save(t.key, p)} />)}
        </div>
      ) : (
        <div className="adm-content-images">
          {SITE_IMAGES.map((im) => {
            const key = `img:${im.src}`;
            const now = edits[key]?.image || im.src;
            return (
              <div key={im.src} className="adm-card adm-content-image">
                <div className="adm-content-preview">{im.video ? <video src={now} muted playsInline loop autoPlay /> : <img src={now} alt="" />}</div>
                <b>{im.label}</b>
                <div className="adm-row">
                  <UploadButton folder="site" label={im.video ? "استبدال الفيديو" : "استبدال الصورة"} accept={im.video ? "video/mp4,video/webm" : "image/jpeg,image/png,image/webp,image/svg+xml"}
                    onUploaded={([url]) => url && save(key, { image: url })} />
                  {edits[key]?.image && <button className="btn secondary" onClick={() => save(key, { image: null })}>استرجاع الأصل</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AdminShell>
  );
}

function TextRow({ text, edit, showGroup, onSave }: { text: Text; edit?: Edit; showGroup: boolean; onSave: (p: Partial<Edit>) => Promise<boolean> }) {
  const [ar, setAr] = useState(edit?.ar || text.ar);
  const [en, setEn] = useState(edit?.en || text.en);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setAr(edit?.ar || text.ar); setEn(edit?.en || text.en); }, [edit, text]);
  const changed = ar !== (edit?.ar || text.ar) || en !== (edit?.en || text.en);
  const rows = (s: string) => Math.min(8, Math.max(1, Math.ceil(s.length / 70)));

  async function save(reset = false) {
    setBusy(true);
    await onSave(reset ? { ar: null, en: null } : { ar: ar.trim() && ar !== text.ar ? ar : null, en: en.trim() && en !== text.en ? en : null });
    setBusy(false);
  }

  return (
    <div className="adm-card adm-stack">
      {showGroup && <small className="muted">{text.group}</small>}
      <div className="adm-grid2">
        <label className="adm-field"><span>بالعربي</span><textarea className="input" rows={rows(ar)} value={ar} onChange={(e) => setAr(e.target.value)} /></label>
        <label className="adm-field"><span>بالإنجليزي</span><textarea className="input" dir="ltr" rows={rows(en)} value={en} onChange={(e) => setEn(e.target.value)} /></label>
      </div>
      {(changed || edit) && (
        <div className="adm-row">
          {changed && <button className="btn primary" disabled={busy} onClick={() => save()}>{busy ? "جارٍ الحفظ…" : "حفظ"}</button>}
          {edit && <button className="btn secondary" disabled={busy} onClick={() => save(true)}>استرجاع الأصل</button>}
          {edit && !changed && <small className="muted">الأصل: {text.ar}</small>}
        </div>
      )}
    </div>
  );
}
