import { fail, ok } from "@/lib/api";
import { storePhoto } from "@/lib/image-variants";
import { isR2Configured } from "@/lib/r2";

/** The largest file the server accepts: a hosting limit of 4.5 MB applies, and the browser shrinks photos well below this first. */
export const MAX_UPLOAD_BYTES = 4_200_000;

/** Receives one photo, stores it in every width in Cloudflare R2 and answers with its link. */
/** `showDetail` adds the technical reason to the answer. Only for the signed-in admin, never for customers. */
export async function handlePhotoUpload(req: Request, folder: string, quality: number, showDetail = false): Promise<Response> {
  if (!isR2Configured()) return fail("Photo upload isn't set up yet. Paste image links instead.", 503);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return fail("No photo was received.", 400);
  if (file.size > MAX_UPLOAD_BYTES) return fail("This photo is too large. Please choose a smaller one.", 413);
  try {
    const url = await storePhoto(Buffer.from(await file.arrayBuffer()), folder, { quality });
    return ok({ url });
  } catch (err) {
    console.error("[upload] failed", err);
    const unreadable = err instanceof Error && /not a photo|unsupported image|Input buffer|corrupt/i.test(err.message);
    const detail = showDetail && err instanceof Error ? { detail: err.message.slice(0, 300) } : {};
    return fail(unreadable ? "This file could not be read as a photo. Please use a JPG, PNG or WebP image." : "The photo could not be saved. Please try again.", unreadable ? 400 : 502, detail);
  }
}
