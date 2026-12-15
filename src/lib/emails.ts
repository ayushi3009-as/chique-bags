import { giftBoxCountOf, orderGiftBoxes } from "@/lib/gift";
import { orderPath } from "@/lib/order-access";
import type { Order, OrderItem } from "@prisma/client";
import { sendMail } from "@/lib/mail";
import { getSettings } from "@/lib/settings";
import { appUrl, escapeHtml as e, formatINR } from "@/lib/utils";

type OrderWithItems = Order & { items: OrderItem[] };

function layout(title: string, body: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f7f1e6;font-family:Helvetica,Arial,sans-serif;color:#241f1a">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f7f1e6;padding:24px 12px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e6dccb;border-radius:14px;overflow:hidden">
<tr><td style="background:#241f1a;padding:22px 28px;text-align:center">
<span style="font-family:Georgia,'Times New Roman',serif;font-size:24px;letter-spacing:1px;color:#ffffff">Chique Bags</span></td></tr>
<tr><td style="padding:30px 28px 10px"><h1 style="font-family:Georgia,serif;font-size:22px;margin:0 0 14px;font-weight:600">${e(title)}</h1>${body}</td></tr>
<tr><td style="padding:18px 28px 28px;color:#6b7280;font-size:12px;line-height:1.6;border-top:1px solid #e6dccb">
Handcrafted bags made with love in India.<br>Questions? Just reply to this email.</td></tr>
</table></td></tr></table></body></html>`;
}

const p = (t: string) => `<p style="font-size:15px;line-height:1.65;margin:0 0 14px">${t}</p>`;
const button = (href: string, label: string) =>
  `<p style="margin:22px 0"><a href="${e(href)}" style="background:#b08d57;color:#ffffff;text-decoration:none;padding:13px 26px;border-radius:999px;font-weight:600;font-size:14px;display:inline-block">${e(label)}</a></p>`;

/** Button to an order. A guest has no order page, so theirs invites them to create an account with the same email. */
const orderButton = (order: { id: string; userId: string | null; customerEmail: string }, label = "View your order") =>
  button(appUrl(orderPath(order)), order.userId ? label : "Create an account to track it");

function itemsTable(order: OrderWithItems): string {
  const rows = order.items
    .map(
      (i) => `<tr>
<td style="padding:10px 0;border-bottom:1px solid #e6dccb;font-size:14px">${e(i.name)}${i.variantName ? `<br><span style="color:#6b7280;font-size:12px">${e(i.variantName)}</span>` : ""}</td>
<td style="padding:10px 8px;border-bottom:1px solid #e6dccb;font-size:14px;text-align:center">× ${i.quantity}</td>
<td style="padding:10px 0;border-bottom:1px solid #e6dccb;font-size:14px;text-align:right">${formatINR(i.price * i.quantity)}</td></tr>`
    )
    .join("");
  const line = (label: string, value: string, bold = false) =>
    `<tr><td colspan="2" style="padding:4px 0;font-size:14px;${bold ? "font-weight:700;font-size:16px;padding-top:10px" : "color:#6b7280"}">${label}</td><td style="padding:4px 0;font-size:14px;text-align:right;${bold ? "font-weight:700;font-size:16px;padding-top:10px" : ""}">${value}</td></tr>`;
  return `<table width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px">${rows}
${line("Subtotal", formatINR(order.subtotal))}
${order.discount ? line(`Coupon${order.couponCode ? ` (${e(order.couponCode)})` : ""}`, `−${formatINR(order.discount)}`) : ""}
${line("Shipping", order.shipping ? formatINR(order.shipping) : "Free")}
${giftBoxCountOf(order) > 0 ? line(giftBoxCountOf(order) > 1 ? `Gift boxes (${giftBoxCountOf(order)}) &amp; notes` : "Gift box &amp; note", order.giftFee ? formatINR(order.giftFee) : "Free") : ""}
${line("Total", formatINR(order.total), true)}</table>`;
}

function giftBlock(order: Order): string {
  const boxes = orderGiftBoxes(order);
  if (boxes.length === 0) return "";
  const box = (b: { for: string; note: string }, i: number) =>
    `${boxes.length > 1 ? `<br><strong>Box ${i + 1}${b.for ? ` (${e(b.for)})` : ""}:</strong> ` : "<br>"}${b.note ? `Note card: <em>“${e(b.note)}”</em>` : "No note card message"}`;
  return `<p style="font-size:14px;line-height:1.6;margin:0 0 14px;background:#f6efe3;border-radius:10px;padding:12px 14px"><strong>${boxes.length > 1 ? `${boxes.length} gift boxes included` : "Gift box included"}</strong>${boxes.some((b) => b.note) ? boxes.map(box).join("") : ""}</p>`;
}

function addressBlock(order: Order): string {
  const a = order.shippingAddress as Record<string, string>;
  return `<p style="font-size:14px;line-height:1.6;margin:0 0 14px;color:#374151"><strong>${e(a.name)}</strong><br>${e(a.line1)}${a.line2 ? `, ${e(a.line2)}` : ""}<br>${e(a.city)}, ${e(a.state)} ${e(a.pincode)}<br>${e(a.phone)}</p>`;
}

export async function sendVerificationCode(email: string, code: string, purpose: "SIGNUP" | "CHECKOUT" | "RESET") {
  const reason = {
    SIGNUP: "finish creating your Chique Bags account",
    CHECKOUT: "verify your email and sign in to Chique Bags (your account is created automatically if you are new)",
    RESET: "reset your password",
  }[purpose];
  await sendMail({
    to: email,
    subject: `${code} is your Chique Bags verification code`,
    html: layout(
      "Your verification code",
      p(`Use this code to ${reason}. It expires in 10 minutes.`) +
        `<p style="font-size:34px;letter-spacing:8px;font-weight:700;margin:18px 0;font-family:Georgia,serif">${e(code)}</p>` +
        p("If you didn't ask for this, you can safely ignore this email.")
    ),
  });
}

export async function sendWelcome(name: string, email: string) {
  await sendMail({
    to: email,
    subject: "Welcome to Chique Bags",
    html: layout(
      `Welcome, ${name.split(" ")[0]}`,
      p("Your account is ready. Save your favourites, track your orders and check out faster next time.") +
        button(appUrl("/shop"), "Start shopping")
    ),
  });
}

export async function sendOrderConfirmation(order: OrderWithItems) {
  await sendMail({
    to: order.customerEmail,
    subject: `Order ${order.orderNumber} confirmed`,
    html: layout(
      "Thank you for your order",
      p(`Hi ${e(order.customerName.split(" ")[0])}, we've received order <strong>${e(order.orderNumber)}</strong>. Your payment was successful.`) +
        itemsTable(order) +
        p("<strong>Delivering to</strong>") +
        addressBlock(order) +
        giftBlock(order) +
        orderButton(order) +
        p("We'll email you again as soon as your bag ships.")
    ),
  });
}

export async function sendOrderShipped(order: OrderWithItems) {
  await sendMail({
    to: order.customerEmail,
    subject: `Your order ${order.orderNumber} is on its way`,
    html: layout(
      "Your order has shipped",
      p(`Good news, ${e(order.customerName.split(" ")[0])}! Order <strong>${e(order.orderNumber)}</strong> is on its way.`) +
        (order.courier ? p(`Courier: <strong>${e(order.courier)}</strong>`) : "") +
        (order.trackingNumber && !/^https?:\/\//i.test(order.trackingNumber) ? p(`Tracking no.: <strong>${e(order.trackingNumber)}</strong>`) : "") +
        (order.trackingNumber && /^https?:\/\//i.test(order.trackingNumber) ? button(order.trackingNumber, "Track your order") : orderButton(order)) +
        addressBlock(order)
    ),
  });
}

export async function sendOrderDelivered(order: OrderWithItems) {
  await sendMail({
    to: order.customerEmail,
    subject: `Order ${order.orderNumber} delivered`,
    html: layout(
      "Your order has been delivered",
      p(`We hope you love your new bag, ${e(order.customerName.split(" ")[0])}. Tag us <strong>@chiquebagsofficial</strong> on Instagram, we'd love to see how you style it.`) +
        orderButton(order, "Review your purchase")
    ),
  });
}

export async function sendOrderCancelled(order: OrderWithItems, refundNote?: string) {
  await sendMail({
    to: order.customerEmail,
    subject: `Order ${order.orderNumber} cancelled`,
    html: layout(
      "Your order was cancelled",
      p(`Order <strong>${e(order.orderNumber)}</strong> has been cancelled.`) +
        (refundNote ? p(e(refundNote)) : "") +
        p("If this wasn't expected, just reply to this email and we'll help.")
    ),
  });
}

export async function sendOwnerNewOrder(order: OrderWithItems) {
  const s = await getSettings();
  if (!s.ownerEmail) return;
  await sendMail({
    to: s.ownerEmail,
    subject: `New order ${order.orderNumber} (${formatINR(order.total)})`,
    html: layout(
      "You have a new order",
      p(`<strong>${e(order.customerName)}</strong> (${e(order.customerEmail || "no email given")}, ${e(order.customerPhone)}) placed order <strong>${e(order.orderNumber)}</strong>, paid online.`) +
        itemsTable(order) +
        addressBlock(order) +
        giftBlock(order) +
        button(appUrl(`/admin/orders/${order.id}`), "Open in admin")
    ),
  });
}

export async function sendContactMessage(msg: { name: string; email: string; phone?: string | null; message: string }) {
  const s = await getSettings();
  const to = s.ownerEmail || s.contactEmail;
  await sendMail({
    to,
    replyTo: msg.email,
    subject: `New message from ${msg.name}`,
    html: layout(
      "New contact message",
      p(`<strong>${e(msg.name)}</strong> &lt;${e(msg.email)}&gt;${msg.phone ? ` · ${e(msg.phone)}` : ""}`) +
        `<p style="white-space:pre-wrap;font-size:15px;line-height:1.65;background:#f7f1e6;padding:14px;border-radius:10px">${e(msg.message)}</p>`
    ),
  });
  await sendMail({
    to: msg.email,
    subject: "We got your message",
    html: layout("Thanks for reaching out", p(`Hi ${e(msg.name.split(" ")[0])}, we've received your message and will reply within one working day.`)),
  });
}

// ─── Returns & refunds ──────────────────────────────────────────────────

type ReturnLike = { number: string; reason: string; refundAmount: number; details: string };

export async function sendReturnReceived(order: Order, ret: ReturnLike, byStore: boolean) {
  const s = await getSettings();
  if (!byStore) {
    await sendMail({
      to: order.customerEmail,
      subject: `We received your request ${ret.number}`,
      html: layout(
        "We've received your request",
        p(`Hi ${e(order.customerName.split(" ")[0])}, we're sorry your bag wasn't right. Your request <strong>${e(ret.number)}</strong> for order <strong>${e(order.orderNumber)}</strong> is with our team, and we'll update you within one working day.`) +
          orderButton(order, "View your request")
      ),
    });
  }
  if (s.ownerEmail) {
    await sendMail({
      to: s.ownerEmail,
      subject: `${byStore ? "Return recorded" : "New return request"} ${ret.number} (${order.orderNumber})`,
      html: layout(
        byStore ? "Return recorded" : "New return request",
        p(`<strong>${e(order.customerName)}</strong> · order <strong>${e(order.orderNumber)}</strong> · reason: ${e(ret.reason.replace(/_/g, " ").toLowerCase())}`) +
          `<p style="white-space:pre-wrap;font-size:15px;line-height:1.6;background:#f8f2e9;padding:14px">${e(ret.details)}</p>` +
          button(appUrl("/admin/returns"), "Open returns")
      ),
    });
  }
}

export async function sendReturnUpdate(order: Order, ret: ReturnLike, status: string, note?: string, amount?: number) {
  const first = e(order.customerName.split(" ")[0]);
  const noteHtml = note ? p(`<em>${e(note)}</em>`) : "";
  const content: Record<string, { subject: string; title: string; body: string } | undefined> = {
    APPROVED: {
      subject: `Request ${ret.number} approved`,
      title: "Your request has been approved",
      body: p(`Hi ${first}, we've approved request <strong>${e(ret.number)}</strong>. Our team will contact you shortly about the next step.`) + noteHtml,
    },
    REJECTED: {
      subject: `Update on request ${ret.number}`,
      title: "About your request",
      body: p(`Hi ${first}, after reviewing request <strong>${e(ret.number)}</strong> we're unable to approve it.`) + noteHtml + p("If you'd like us to take another look, just reply to this email."),
    },
    RECEIVED: {
      subject: `We received your return ${ret.number}`,
      title: "We've received your item",
      body: p(`Hi ${first}, your item for request <strong>${e(ret.number)}</strong> has reached us. We'll process your refund shortly.`) + noteHtml,
    },
    REFUNDED: {
      subject: `Refund of ${formatINR(amount ?? ret.refundAmount)} issued`,
      title: "Your refund has been issued",
      body: p(`Hi ${first}, we've refunded <strong>${formatINR(amount ?? ret.refundAmount)}</strong> for request <strong>${e(ret.number)}</strong> to your original payment method. It usually appears within 5 to 7 working days.`) + noteHtml,
    },
  };
  const c = content[status];
  if (!c) return;
  await sendMail({ to: order.customerEmail, subject: c.subject, html: layout(c.title, c.body + orderButton(order)) });
}
