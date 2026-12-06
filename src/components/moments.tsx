"use client";

import { ImagePlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Moment } from "@/lib/moments";
import { api, Button, Drawer, Field, Input, Notice, Textarea } from "./ui";

const MAX_SIDE = 1800;

/** Shrinks a photo in the browser before upload. Re-encoding also drops the location data phones embed. */
async function shrink(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} could not be read as a photo in this browser. Try a JPEG or PNG.`);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.86));
  if (!blob) throw new Error(`${file.name} could not be prepared for upload.`);
  return blob;
}

export function MomentEditor({ open, onClose, moment, defaultDay }: { open: boolean; onClose: () => void; moment: Moment | null; defaultDay: string }) {
  const router = useRouter();
  const [title, setTitle] = useState(moment?.title ?? "");
  const [day, setDay] = useState(moment?.day ?? defaultDay);
  const [note, setNote] = useState(moment?.note ?? "");
  const [kept, setKept] = useState<string[]>(moment?.photos ?? []);
  const [added, setAdded] = useState<{ file: File; url: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const pick = (files: FileList | null) => {
    if (!files) return;
    const next = [...files].filter((f) => f.type.startsWith("image/")).map((file) => { const url = URL.createObjectURL(file); urls.current.push(url); return { file, url }; });
    setAdded((a) => [...a, ...next].slice(0, Math.max(0, 12 - kept.length)));
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setBusy("Saving");
      let id = moment?.id;
      if (id) await api(`/api/moments/${id}`, { method: "PATCH", json: { title, day, note } });
      else id = (await api<{ id: string }>("/api/moments", { json: { title, day, note } })).id;
      for (const gone of (moment?.photos ?? []).filter((p) => !kept.includes(p))) await api(`/api/photos/${gone}`, { method: "DELETE", json: {} });
      for (const [i, a] of added.entries()) {
        setBusy(`Uploading photo ${i + 1} of ${added.length}`);
        const res = await fetch(`/api/photos?moment=${encodeURIComponent(id)}`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: await shrink(a.file) });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "A photo could not be uploaded.");
      }
      router.refresh();
      onClose();
    } catch (err) {
      setError(`${(err as Error).message}${moment ? "" : " The entry itself may already be saved; check the timeline before trying again."}`);
      router.refresh();
    }
    setBusy(null);
  }

  async function remove() {
    if (!moment || !confirm("Delete this entry and its photos? This cannot be undone.")) return;
    setBusy("Deleting");
    try { await api(`/api/moments/${moment.id}`, { method: "DELETE", json: {} }); router.refresh(); onClose(); } catch (err) { setError((err as Error).message); }
    setBusy(null);
  }

  const thumb = "relative aspect-square overflow-hidden rounded-2xl bg-ink";
  const removeBtn = "absolute right-1.5 top-1.5 grid size-7 cursor-pointer place-items-center rounded-full bg-black/70 text-white hover:bg-black";

  return (
    <Drawer open={open} onClose={onClose} title={moment ? "Edit entry" : "Add to our timeline"}>
      <form onSubmit={save} className="space-y-5">
        <p className="text-sm leading-relaxed text-mute">Your own entry: a trip, a first, a photo you want to keep here. It sits in the timeline next to the detected events and does not change any score.</p>
        <Field label="What happened"><Input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Weekend in Tbilisi" autoFocus /></Field>
        <Field label="Date"><Input type="date" required value={day} onChange={(e) => setDay(e.target.value)} className="[color-scheme:dark]" /></Field>
        <Field label="Note (optional)"><Textarea rows={4} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>

        <div>
          <p className="mb-2 text-sm font-semibold text-mute">Photos</p>
          <div className="grid grid-cols-3 gap-2.5">
            {kept.map((id) => (
              <div key={id} className={thumb}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/photos/${id}`} alt="" className="size-full object-cover" />
                <button type="button" aria-label="Remove photo" className={removeBtn} onClick={() => setKept((k) => k.filter((x) => x !== id))}><X className="size-3.5" strokeWidth={3} /></button>
              </div>
            ))}
            {added.map((a) => (
              <div key={a.url} className={thumb}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.url} alt="" className="size-full object-cover" />
                <button type="button" aria-label="Remove photo" className={removeBtn} onClick={() => setAdded((l) => l.filter((x) => x !== a))}><X className="size-3.5" strokeWidth={3} /></button>
              </div>
            ))}
            {kept.length + added.length < 12 && (
              <button type="button" onClick={() => picker.current?.click()} className="grid aspect-square cursor-pointer place-items-center rounded-2xl border-2 border-dashed border-line-strong text-mute transition-colors hover:border-violet hover:text-paper">
                <span className="text-center text-[13px] font-bold"><ImagePlus className="mx-auto mb-1.5 size-5" />Add photos</span>
              </button>
            )}
          </div>
          <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
          <p className="mt-2 text-[13px] leading-snug text-faint">Up to 12. Photos are made smaller before upload, stored encrypted, and only visible to people with access to this dashboard.</p>
        </div>

        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" busy={!!busy}>{busy ?? (moment ? "Save changes" : "Add entry")}</Button>
          <Button type="button" variant="ghost" onClick={onClose} disabled={!!busy}>Cancel</Button>
          {moment && <Button type="button" variant="danger" className="ml-auto" onClick={remove} disabled={!!busy}>Delete</Button>}
        </div>
      </form>
    </Drawer>
  );
}

export function Lightbox({ photos, index, onClose, onIndex }: { photos: string[]; index: number; onClose: () => void; onIndex: (i: number) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onIndex((index + 1) % photos.length);
      if (e.key === "ArrowLeft") onIndex((index - 1 + photos.length) % photos.length);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, photos.length, onClose, onIndex]);
  return (
    <div role="dialog" aria-modal="true" aria-label="Photo" className="anim-fade fixed inset-0 z-[60] grid place-items-center bg-black/90 p-4" onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/photos/${photos[index]}`} alt="" className="max-h-full max-w-full rounded-2xl object-contain" onClick={(e) => { e.stopPropagation(); if (photos.length > 1) onIndex((index + 1) % photos.length); }} />
      <button aria-label="Close" onClick={onClose} className="absolute right-4 top-4 grid size-10 cursor-pointer place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"><X className="size-4" strokeWidth={3} /></button>
      {photos.length > 1 && <p className="absolute bottom-5 rounded-full bg-white/15 px-3 py-1 text-[13px] font-bold text-white">{index + 1} of {photos.length}</p>}
    </div>
  );
}
