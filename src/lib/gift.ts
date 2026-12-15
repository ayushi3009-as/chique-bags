/** The real Chique Bags gift box photo. Shown unless the owner sets their own photo in Admin > Settings. */
export const DEFAULT_GIFT_IMAGE = "/gifting/gift-box.jpg";
/** The seed script stores stock placeholder photos under these Cloudinary folders; they count as "not set". */
const PLACEHOLDER = /chique-bags\/(stock|seed)\//;

/** The gift box photo to show: the owner's own photo if one is set, otherwise the real gift box photo. */
export function giftBoxPhoto(custom: string): string {
  return custom && !PLACEHOLDER.test(custom) ? custom : DEFAULT_GIFT_IMAGE;
}

/** One gift box: what goes in it, and the message to write on its card. Every box has its own card. */
export type GiftBox = { for: string; note: string };

/** Longest message that fits on a card. */
export const GIFT_NOTE_MAX = 200;

/** The number of items (bags) in an order. A gift box can hold one item or all of them. */
export const unitsOf = (items: { quantity: number }[]) => items.reduce((n, i) => n + i.quantity, 0);

/**
 * What goes in each gift box.
 * One box for the whole order, one box for each item, or (not offered in the shop, but safe) any number in between.
 */
export function giftBoxLabels(items: { name: string; quantity: number }[], boxes: number): string[] {
  const units = unitsOf(items);
  if (boxes <= 0) return [];
  if (boxes === 1) return [units === 1 ? items[0].name : "All items together"];
  if (boxes === units) {
    return items.flatMap((i) => Array.from({ length: i.quantity }, (_, k) => (i.quantity > 1 ? `${i.name} (${k + 1} of ${i.quantity})` : i.name)));
  }
  return Array.from({ length: boxes }, (_, k) => `Gift box ${k + 1}`);
}

/** How many gift boxes an order has. Orders placed before boxes were counted only have a yes/no, which is one box. */
export function giftBoxCountOf(o: { giftBox: boolean; giftBoxCount: number }): number {
  return o.giftBoxCount > 0 ? o.giftBoxCount : o.giftBox ? 1 : 0;
}

/** The boxes of an order, each with its note. Reads the new per-box notes, or the single note of an older order. */
export function orderGiftBoxes(o: { giftBox: boolean; giftBoxCount: number; giftNotes: unknown; giftNote: string | null }): GiftBox[] {
  const count = giftBoxCountOf(o);
  if (count === 0) return [];
  if (Array.isArray(o.giftNotes)) {
    return o.giftNotes
      .filter((b): b is { for?: unknown; note?: unknown } => typeof b === "object" && b !== null)
      .map((b, i) => ({ for: typeof b.for === "string" && b.for ? b.for : count === 1 ? "" : `Gift box ${i + 1}`, note: typeof b.note === "string" ? b.note : "" }));
  }
  return [{ for: "", note: o.giftNote ?? "" }];
}

/** "Gift box" or "Gift boxes (3)", for price lines and headings. */
export const giftBoxWord = (count: number) => (count > 1 ? `Gift boxes (${count})` : "Gift box");
