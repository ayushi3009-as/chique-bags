import { z } from "zod";
import { fail, limit, ok, parseBody } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { createOrder } from "@/lib/checkout";
import { prisma } from "@/lib/db";
import { hasAutoName } from "@/lib/guest-account";
import { getKeyId } from "@/lib/razorpay";
import { addressSchema, cartSchema, emailSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";

const schema = z.object({
  email: emailSchema.or(z.literal("")).optional(), // a guest's email (optional); a signed-in customer's own email is used instead
  items: cartSchema,
  address: addressSchema,
  couponCode: z.string().trim().max(40).nullish(),
  expectedTotal: z.number().int().nonnegative().optional(),
  // How many gift boxes (0 none, 1 for the whole bag, or one for each item) and the message for each box's card.
  giftBoxes: z.number().int().min(0).max(50).optional(),
  giftNotes: z.array(z.string().trim().max(200, "A gift note can be up to 200 characters")).max(50).optional(),
  // The older single-box fields, still accepted from a checkout page that was opened before this change.
  giftBox: z.boolean().optional(),
  giftNote: z.string().trim().max(200, "A gift note can be up to 200 characters").nullish(),
});

// Anyone can order. A signed-in customer (including one who verified their email with a code at checkout) orders on
// their account; otherwise it is a guest order. A guest's email is optional: with one, the confirmation and updates are
// emailed and the order joins their account if they later verify it; without one they are reached on the phone number
// in the delivery address. Every order gets a private link token so the guest can come back to it.
export async function POST(req: Request) {
  const user = await getSessionUser();
  const parsed = await parseBody(req, schema);
  if ("error" in parsed) return parsed.error;
  const { email, items, address, couponCode, expectedTotal, giftBox, giftNote } = parsed.data;
  const giftBoxes = parsed.data.giftBoxes ?? (giftBox ? 1 : 0);
  const giftNotes = parsed.data.giftNotes ?? (giftNote ? [giftNote] : []);

  const contactEmail = user?.email ?? email ?? "";

  const limited = await limit(req, "checkout", 12, 10 * 60_000, user?.id ?? "");
  if (limited) return limited;

  // An account made at checkout starts with a name taken from the email: use the name on the address instead.
  let customerName = user?.name ?? address.name;
  if (user && hasAutoName(user)) {
    customerName = address.name;
    await prisma.user.update({ where: { id: user.id }, data: { name: address.name, ...(user.phone ? {} : { phone: address.phone }) } });
  }

  const result = await createOrder({
    userId: user?.id ?? null,
    name: customerName,
    email: contactEmail,
    phone: address.phone,
    address,
    items,
    couponCode,
    expectedTotal,
    giftBoxes,
    giftNotes,
  });
  if (!result.ok) return fail(result.error, result.status, { code: result.code, total: result.total });

  return ok(
    {
      orderId: result.orderId,
      orderNumber: result.orderNumber,
      accessToken: result.accessToken,
      method: result.method,
      razorpayOrderId: result.razorpayOrderId,
      amount: result.amountPaise,
      currency: "INR",
      keyId: getKeyId() || null,
      simulated: result.simulated ?? false,
    },
    201
  );
}
