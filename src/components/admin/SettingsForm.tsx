"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { uploadImages } from "@/lib/upload-client";
import { DEFAULT_GIFT_IMAGE, giftBoxPhoto } from "@/lib/gift";
import type { Settings } from "@/lib/settings";

export default function SettingsForm({ initial }: { initial: Settings }) {
  const router = useRouter();
  const [announcement, setAnnouncement] = useState(initial.announcement);
  const [giftOn, setGiftOn] = useState(initial.giftBoxEnabled);
  // Kept as text while typing, so clearing the box or typing "0" behaves normally; checked when saving.
  const [fee, setFee] = useState(String(initial.giftBoxFee));
  const [image, setImage] = useState(initial.giftBoxImage);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Shows exactly what the shop will show: the uploaded photo, or the standard gift box photo when none is set.
  const preview = giftBoxPhoto(image);
  const usingDefault = preview === DEFAULT_GIFT_IMAGE;

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setMsg(null);
    try {
      const [url] = await uploadImages([files[0]]);
      setImage(url);
      setMsg({ ok: true, text: "Photo uploaded. Press “Save settings” to use it on the website." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Upload failed" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const price = fee.trim() === "" ? 0 : Number(fee);
    if (!Number.isInteger(price) || price < 0 || price > 100000) {
      setMsg({ ok: false, text: "Enter the gift box price as a whole number of rupees (0 for free)." });
      return;
    }
    setBusy(true);
    const res = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ announcement, giftBoxEnabled: giftOn, giftBoxFee: price, giftBoxImage: image }),
    });
    setBusy(false);
    if (res.ok) {
      setFee(String(price));
      setMsg({ ok: true, text: "Settings saved. The website now shows the new gift box price and photo." });
      router.refresh();
    } else setMsg({ ok: false, text: (await res.json().catch(() => ({}))).error ?? "Could not save" });
  }

  const sec = "card grid gap-4 p-6 sm:grid-cols-2";
  return (
    <form onSubmit={save} className="max-w-3xl space-y-6">
      <section className={sec}>
        <h2 className="font-serif text-lg font-semibold sm:col-span-2">Storefront</h2>
        <div className="sm:col-span-2"><label className="label" htmlFor="s-ann">Announcement bar text (leave empty to hide)</label><input id="s-ann" className="input" value={announcement} onChange={(e) => setAnnouncement(e.target.value)} /></div>
      </section>

      <section className={sec}>
        <h2 className="font-serif text-lg font-semibold sm:col-span-2">Gift box</h2>
        <label className="flex items-center gap-3 text-sm sm:col-span-2"><input type="checkbox" checked={giftOn} onChange={(e) => setGiftOn(e.target.checked)} className="h-4 w-4 accent-[#241f1a]" /> Let customers add a gift box and note</label>
        <div>
          <label className="label" htmlFor="s-gift">Gift box price (₹ per box, 0 = free)</label>
          <input id="s-gift" type="number" inputMode="numeric" min={0} step={1} className="input" value={fee} onChange={(e) => setFee(e.target.value)} />
          <p className="mt-1.5 text-xs text-muted">Charged once per order, however many bags are in it. It is added at checkout and printed on the invoice.</p>
        </div>
        <div className="sm:col-span-2">
          <label className="label">Gift box photo</label>
          <div className="flex flex-wrap items-start gap-4">
            <div className="relative h-36 w-36 shrink-0 overflow-hidden rounded-sm border border-line bg-cream">
              <Image src={preview} alt="Gift box photo" fill sizes="144px" className="object-cover object-[50%_58%]" />
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-line btn-sm" disabled={uploading} onClick={() => fileRef.current?.click()}><ImagePlus size={15} /> {uploading ? "Uploading…" : image ? "Change photo" : "Upload photo"}</button>
                {image && <button type="button" className="btn btn-line btn-sm" onClick={() => setImage("")}><Trash2 size={15} /> Use the standard photo</button>}
              </div>
              <p className="max-w-sm text-xs leading-relaxed text-muted">{usingDefault ? "Showing the standard Chique Bags gift box photo." : "Your photo."} It appears on the homepage, the Gifting page and at checkout. Press “Save settings” after choosing it.</p>
            </div>
          </div>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files)} />
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <button className="btn btn-dark" disabled={busy || uploading}>{busy ? "Saving…" : "Save settings"}</button>
        {msg && <p role="status" className={`text-sm font-medium ${msg.ok ? "text-emerald-700" : "text-berry"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}
