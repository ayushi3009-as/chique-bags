"use client";

import { isStoredPhoto, photoAtWidth } from "@/lib/image-widths";

/**
 * Serves shop photos straight from Cloudinary, already resized for the screen that asked for them.
 * The built-in Vercel image optimiser is not used, because its free allowance (5,000 conversions a month) ran out
 * and Cloudinary already does the same job. Photos that live in this project's public folder are served as they are.
 */
export default function imageLoader({ src, width }: { src: string; width: number; quality?: number }): string {
  const w = Math.min(Math.max(Math.round(width), 16), 2400);
  // Photos in our own storage (Cloudflare R2) exist in a few ready-made widths: pick the smallest one that is big enough.
  if (isStoredPhoto(src)) return photoAtWidth(src, w);
  if (src.includes("res.cloudinary.com") && src.includes("/image/upload/")) {
    // f_auto picks WebP/AVIF for each browser, q_auto the smallest size that still looks right, c_limit never enlarges.
    return src.replace("/image/upload/", `/image/upload/f_auto,q_auto,c_limit,w_${w}/`);
  }
  if (src.includes("images.unsplash.com")) {
    const u = new URL(src);
    u.searchParams.set("w", String(w));
    u.searchParams.set("q", "75");
    u.searchParams.set("auto", "format");
    return u.toString();
  }
  return src;
}
