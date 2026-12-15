/**
 * Uploads photos from the browser. Each photo is first shrunk right here (phone photos are often 5 to 10 MB), then sent to our server,
 * which stores it in Cloudflare R2 in every size the shop needs. Returns the link to each stored photo.
 *
 * `endpoint` is the admin's upload route by default; customers' return photos use "/api/account/upload".
 */
const MAX_SIDE = 2000;
const KEEP_AS_IS_BYTES = 1_500_000;
const SERVER_LIMIT_BYTES = 4_000_000;

async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose a photo (JPG, PNG or WebP).");
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= MAX_SIDE && file.size <= KEEP_AS_IS_BYTES) {
      bitmap.close();
      return file;
    }
    const scale = Math.min(1, MAX_SIDE / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.fillStyle = "#fff"; // transparent areas become white, as JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (blob) return blob;
  } catch {
    /* this browser could not read the photo: send it as it is if it is small enough */
  }
  if (file.size <= SERVER_LIMIT_BYTES) return file;
  throw new Error("This photo could not be prepared. Please save it as a JPG or PNG and try again.");
}

export async function uploadImages(files: FileList | File[], endpoint = "/api/admin/upload"): Promise<string[]> {
  const urls: string[] = [];
  for (const file of Array.from(files)) {
    const photo = await shrink(file);
    if (photo.size > SERVER_LIMIT_BYTES) throw new Error("This photo is still too large. Please choose a smaller one.");
    const fd = new FormData();
    fd.append("file", photo, file.name.replace(/\.[^.]+$/, "") + (photo.type === "image/jpeg" ? ".jpg" : ""));
    const res = await fetch(endpoint, { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data.error ?? "Upload failed") + (data.detail ? ` (${data.detail})` : ""));
    urls.push(data.url);
  }
  return urls;
}
