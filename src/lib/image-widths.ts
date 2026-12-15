/**
 * Every uploaded photo is stored in these widths (pixels), as WebP, so a phone fetches a small file and a big screen a large one.
 * The file is called <width>.webp, e.g. img/chique-bags/products/abc123/800.webp. The shop page picks the smallest width that is big enough.
 * Shared by the upload code (server) and the image loader (browser), so it must not import anything heavy.
 */
export const IMAGE_WIDTHS = [400, 800, 1200, 1800] as const;

/** True for a link to one of our stored photos, whatever web address the bucket is served from. */
export const isStoredPhoto = (src: string) => /\/img\/.+\/\d+\.webp(?:$|\?)/.test(src);

/** The same photo in the smallest stored width that is at least `width` wide (or the largest, if none is). */
export function photoAtWidth(src: string, width: number): string {
  const pick = IMAGE_WIDTHS.find((w) => w >= width) ?? IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1];
  return src.replace(/\/\d+\.webp/, `/${pick}.webp`);
}
