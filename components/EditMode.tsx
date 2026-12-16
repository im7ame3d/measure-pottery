"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { contentEntry, patchContent } from "@/lib/content-store";
import { SITE_IMAGES } from "@/lib/site-images";
import { useLang } from "./Lang";

type Entry = { key: string; en: string; ar: string };
type Editing = { el: HTMLElement; keys: string[]; nodes: ChildNode[]; values: (string | null)[] };

const ADMIN_SESSION = "measure-admin"; // the admin dashboard's sign-in, kept in this browser
const EDIT_FLAG = "measure-edit";
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const isFile = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
const store = (fn: () => void) => { try { fn(); } catch { /* private mode */ } };

/**
 * On-page editing for the admin. Signed-in admins get an «تعديل الصفحة» button on the site; in edit
 * mode any wording can be clicked and retyped, and the site's photos, logos and hero video can be
 * replaced by dropping a file on them (or clicking them). Edits go to site_content.
 */
export default function EditMode() {
  const lang = useLang();
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [on, setOn] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const manifest = useRef<Entry[]>([]);
  const editRef = useRef<Editing | null>(null);
  editRef.current = editing;

  // Only browsers where the admin has signed in load anything (no extra code for shoppers).
  useEffect(() => {
    let has = false;
    store(() => { has = !!localStorage.getItem(ADMIN_SESSION); });
    if (!has) return;
    import("@/lib/admin").then(async ({ admin }) => {
      const { data } = await admin().rpc("is_admin");
      if (data !== true) return;
      setIsAdmin(true);
      let flag = new URLSearchParams(location.search).has("edit");
      store(() => { flag ||= sessionStorage.getItem(EDIT_FLAG) === "1"; });
      if (flag) { store(() => sessionStorage.setItem(EDIT_FLAG, "1")); setOn(true); }
    });
  }, []);

  const toggle = (v: boolean) => { store(() => sessionStorage.setItem(EDIT_FLAG, v ? "1" : "0")); setOn(v); };
  const flash = (s: string) => { setNote(s); window.setTimeout(() => setNote((n) => (n === s ? "" : n)), 3500); };

  /** Marks every wording and site image on the page that can be edited. */
  const scan = useCallback(() => {
    const byText = new Map<string, string[]>();
    for (const e of manifest.current) {
      const shown = norm(contentEntry(e.key)?.[lang] || e[lang]);
      if (shown) byText.set(shown, [...(byText.get(shown) ?? []), e.key]);
    }
    document.querySelectorAll("[data-edit-key]").forEach((el) => el.removeAttribute("data-edit-key"));
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("body *"))) {
      if (el.closest(".edit-ui, script, style, svg, select, option, textarea, input")) continue;
      const text = norm(el.textContent ?? "");
      const keys = text.length < 2000 ? byText.get(text) : undefined;
      if (!keys || Array.from(el.children).some((c) => norm(c.textContent ?? "") === text)) continue;
      el.dataset.editKey = keys.join(" ");
    }

    const now = SITE_IMAGES.map((s) => ({ src: s.src, cur: contentEntry(`img:${s.src}`)?.image || s.src }));
    const find = (a: string | null) => (a ? now.find((i) => a === i.cur || a.endsWith(i.cur))?.src : undefined);
    document.querySelectorAll<HTMLElement>("img, video").forEach((el) => {
      const src = find(el.getAttribute("src") ?? el.querySelector("source")?.getAttribute("src") ?? null);
      if (src) el.dataset.editImg = src; else delete el.dataset.editImg;
      const poster = el.tagName === "VIDEO" ? find(el.getAttribute("poster")) : undefined;
      if (poster) el.dataset.editPoster = poster;
    });
  }, [lang]);

  // Edit mode on/off: load the list of wordings, mark the page, and keep marking it as it changes.
  useEffect(() => {
    document.documentElement.classList.toggle("editing", on);
    if (!on) {
      document.querySelectorAll("[data-edit-key]").forEach((el) => el.removeAttribute("data-edit-key"));
      document.querySelectorAll("[data-edit-img]").forEach((el) => el.removeAttribute("data-edit-img"));
      return;
    }
    let timer = 0;
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { if (!editRef.current) scan(); }, 250); };
    import("@/lib/content-manifest.json").then((m) => { manifest.current = m.default as Entry[]; scan(); });
    const mo = new MutationObserver(later);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => { mo.disconnect(); window.clearTimeout(timer); };
  }, [on, scan]);

  const finish = useCallback((ed: Editing, value?: string) => {
    const { el, nodes, values } = ed;
    el.removeAttribute("contenteditable");
    el.removeAttribute("data-editing");
    // Put React's own nodes back, so the page keeps updating normally.
    el.replaceChildren(...nodes);
    nodes.forEach((n, i) => { if (n.nodeType === Node.TEXT_NODE) n.nodeValue = values[i]; });
    if (value !== undefined && nodes.length === 1 && nodes[0].nodeType === Node.TEXT_NODE) nodes[0].nodeValue = value;
    setEditing(null);
  }, []);

  const startEdit = useCallback((el: HTMLElement) => {
    if (editRef.current) finish(editRef.current);
    const nodes = Array.from(el.childNodes);
    const ed: Editing = { el, keys: (el.dataset.editKey ?? "").split(" ").filter(Boolean), nodes, values: nodes.map((n) => n.nodeValue) };
    el.contentEditable = "plaintext-only";
    if (el.contentEditable !== "plaintext-only") el.contentEditable = "true";
    el.dataset.editing = "";
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    setEditing(ed);
  }, [finish]);

  const save = useCallback(async (reset = false) => {
    const ed = editRef.current;
    if (!ed) return;
    const value = ed.el.innerText.replace(/ /g, " ").trim();
    if (!value && !reset) { flash("النص فاضي"); return; }
    setBusy(true);
    const { admin, refreshSite } = await import("@/lib/admin");
    let failed = false;
    let shown = value;
    for (const key of ed.keys) {
      const orig = manifest.current.find((e) => e.key === key);
      if (!orig) continue;
      const row = { ...contentEntry(key) };
      row[lang] = reset || value === orig[lang] ? null : value;
      if (reset) shown = orig[lang];
      const empty = !row.ar && !row.en && !row.image;
      const { error } = empty
        ? await admin().from("site_content").delete().eq("key", key)
        : await admin().from("site_content").upsert({ key, [lang]: row[lang] ?? null, updated_at: new Date().toISOString() });
      if (error) { failed = true; break; }
      patchContent(key, empty ? null : row);
    }
    setBusy(false);
    if (failed) { flash("ما قدرنا نحفظ، جرّب مرة ثانية"); return; }
    finish(ed, shown);
    flash(reset ? "رجّعنا النص الأصلي" : "حفظناه");
    await refreshSite();
    router.refresh();
  }, [finish, lang, router]);

  const cancel = useCallback(() => { if (editRef.current) finish(editRef.current); }, [finish]);

  const replaceImage = useCallback(async (el: HTMLElement, file: File) => {
    const video = file.type.startsWith("video/");
    if (!video && !file.type.startsWith("image/")) { flash("الملف لازم يكون صورة أو فيديو"); return; }
    // A video takes a new video, or a still image for its cover; everything else takes an image.
    const src = el instanceof HTMLVideoElement ? (video ? el.dataset.editImg : el.dataset.editPoster) : video ? undefined : el.dataset.editImg;
    if (!src) { flash("هنا صورة فقط"); return; }
    setBusy(true);
    el.classList.add("edit-busy");
    try {
      const { admin, uploadImage, refreshSite } = await import("@/lib/admin");
      const url = await uploadImage(file, "site");
      const { error } = await admin().from("site_content").upsert({ key: `img:${src}`, image: url, updated_at: new Date().toISOString() });
      if (error) throw error;
      patchContent(`img:${src}`, { ...contentEntry(`img:${src}`), image: url });
      // Show it now everywhere it appears on this page.
      document.querySelectorAll<HTMLElement>(`[data-edit-img="${src}"]`).forEach((n) => {
        if (n instanceof HTMLVideoElement) { n.src = url; n.load(); } else n.setAttribute("src", url);
      });
      document.querySelectorAll<HTMLVideoElement>(`[data-edit-poster="${src}"]`).forEach((n) => { n.poster = url; });
      flash("حفظناها");
      await refreshSite();
      router.refresh();
    } catch {
      flash("ما قدرنا نرفعها، جرّب مرة ثانية");
    } finally {
      el.classList.remove("edit-busy");
      setBusy(false);
    }
  }, [router]);

  // Clicks and drops while editing: text starts editing, images open a file picker or take the dropped file.
  useEffect(() => {
    if (!on) return;
    const imageAt = (x: number, y: number) =>
      document.elementsFromPoint(x, y).find((n): n is HTMLElement => n instanceof HTMLElement && !!(n.dataset.editImg || n.dataset.editPoster));
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest(".edit-ui") || t.closest("[data-editing]")) return;
      const text = t.closest<HTMLElement>("[data-edit-key]");
      const img = text && !t.closest("img, video") ? undefined : imageAt(e.clientX, e.clientY);
      if (!text && !img) return;
      e.preventDefault();
      e.stopPropagation();
      if (img) {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = img.tagName === "VIDEO" ? "video/*,image/*" : "image/*";
        input.onchange = () => { const f = input.files?.[0]; if (f) replaceImage(img, f); };
        input.click();
      } else if (text) startEdit(text);
    };
    let over: HTMLElement | undefined;
    const mark = (n?: HTMLElement) => { if (over !== n) { over?.classList.remove("edit-drop"); n?.classList.add("edit-drop"); over = n; } };
    const onOver = (e: DragEvent) => { if (!isFile(e)) return; e.preventDefault(); mark(imageAt(e.clientX, e.clientY)); };
    const onLeave = (e: DragEvent) => { if (!e.relatedTarget) mark(undefined); };
    const onDrop = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      const target = imageAt(e.clientX, e.clientY);
      mark(undefined);
      const f = e.dataTransfer?.files[0];
      if (target && f) replaceImage(target, f);
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("dragover", onOver);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("drop", onDrop);
      mark(undefined);
    };
  }, [on, startEdit, replaceImage]);

  // Enter saves (Shift+Enter for a new line), Escape cancels.
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); cancel(); }
      else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); }
    };
    editing.el.addEventListener("keydown", onKey);
    return () => editing.el.removeEventListener("keydown", onKey);
  }, [editing, save, cancel]);

  if (!isAdmin) return null;
  const edited = editing?.keys.some((k) => contentEntry(k)?.[lang]);

  return (
    <div className="edit-ui" dir="rtl" lang="ar">
      {note && <span className="edit-note">{note}</span>}
      {busy && !note && <span className="edit-note">لحظة…</span>}
      {editing ? (
        <>
          <button className="edit-btn primary" onClick={() => save()} disabled={busy}>حفظ</button>
          <button className="edit-btn" onClick={cancel} disabled={busy}>إلغاء</button>
          {edited && <button className="edit-btn" onClick={() => save(true)} disabled={busy}>النص الأصلي</button>}
        </>
      ) : on ? (
        <button className="edit-btn" onClick={() => toggle(false)}>إنهاء التعديل</button>
      ) : (
        <button className="edit-btn" onClick={() => toggle(true)}>تعديل الصفحة</button>
      )}
    </div>
  );
}
