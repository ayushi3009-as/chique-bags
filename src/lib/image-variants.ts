import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { IMAGE_WIDTHS } from "@/lib/image-widths";
import { putObject } from "@/lib/r2";

export interface StoreOptions {
  /** WebP quality, 1 to 100. */
  quality?: number;
}

/** Makes every stored width of one photo (never enlarging it) and returns them ready to upload. */
export async function makeVariants(input: Buffer, quality = 80): Promise<{ width: number; data: Buffer }[]> {
  const meta = await sharp(input, { failOn: "none" }).metadata();
  if (!meta.width || !meta.height) throw new Error("This file is not a photo.");
  // A photo that is already a WebP no wider than this size is kept byte for byte: saving it again would only lose a little quality.
  const alreadyFine = (width: number) => meta.format === "webp" && meta.width! <= width && !meta.orientation;
  return Promise.all(
    IMAGE_WIDTHS.map(async (width) => ({
      width,
      // rotate() applies the phone's "which way is up" flag, so portrait photos stay upright.
      data: alreadyFine(width) ? input : await sharp(input, { failOn: "none" })
        .rotate()
        .resize({ width, height: width * 2, fit: "inside", withoutEnlargement: true })
        .webp({ quality, effort: 4 })
        .toBuffer(),
    })),
  );
}

/**
 * Stores a photo in every width under img/<folder>/<id>/ and returns the link to the largest one.
 * The shop's image loader swaps the width in that link for the one a screen needs.
 */
export async function storePhoto(input: Buffer, folder: string, opts: StoreOptions & { id?: string } = {}): Promise<string> {
  const id = opts.id ?? randomBytes(9).toString("base64url");
  const variants = await makeVariants(input, opts.quality ?? 80);
  const urls = await Promise.all(variants.map((v) => putObject(`img/${folder}/${id}/${v.width}.webp`, v.data, "image/webp")));
  return urls[urls.length - 1];
}
