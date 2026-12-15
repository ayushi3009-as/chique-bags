import { giftBoxCountOf, giftBoxWord, orderGiftBoxes } from "@/lib/gift";
import PayNowButton from "@/components/store/PayNowButton";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Gift } from "lucide-react";
import type { Metadata } from "next";
import { CancelOrderButton } from "@/components/store/AccountForms";
import ReturnRequestForm from "@/components/store/ReturnRequestForm";
import ReturnTimeline, { ReturnStatusBadge } from "@/components/store/ReturnTimeline";
import StatusBadge, { OrderProgress } from "@/components/store/StatusBadge";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canRequestReturn, OPEN_STATUSES, REASON_LABEL, returnDeadline } from "@/lib/returns";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Order details", robots: { index: false } };
export const dynamic = "force-dynamic";

// Older orders stored a tracking link here; newer ones store the courier's tracking number.
const isLink = (v: string) => /^https?:\/\//i.test(v);

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = (await getSessionUser())!;
  const order = await prisma.order.findFirst({ where: { id, userId: user.id }, include: { items: { include: { product: { select: { slug: true } } } }, returns: { include: { events: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "desc" } } } });
  if (!order) notFound();
  const a = order.shippingAddress as Record<string, string>;
  // "No cancellations" policy: only an order that was never paid can be cancelled by the customer.
  const canCancel = ["PENDING", "CONFIRMED", "PROCESSING"].includes(order.status) && (order.paymentStatus === "UNPAID" || order.paymentStatus === "FAILED");
  const paid = order.paymentStatus === "PAID" || order.paymentStatus === "PARTIALLY_REFUNDED" || order.paymentStatus === "REFUNDED";
  const hasOpenReturn = order.returns.some((r) => OPEN_STATUSES.includes(r.status));
  const returnable = canRequestReturn(order) && !hasOpenReturn;

  return (
    <div className="max-w-4xl">
      <Link href="/account/orders" className="text-sm font-medium text-muted hover:text-rose">← All orders</Link>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-3xl font-semibold">{order.orderNumber}</h2>
          <p className="text-sm text-muted">Placed on {formatDate(order.createdAt, true)}</p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {order.status !== "CANCELLED" && order.status !== "PENDING" && <div className="card mt-6 p-6"><OrderProgress status={order.status} /></div>}
      {order.status === "SHIPPED" && (order.trackingNumber || order.courier) && (
        <div className="card mt-4 flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
          <span>
            {order.courier ? <>Shipped with <strong>{order.courier}</strong></> : "Your order is on its way"}
            {order.trackingNumber && !isLink(order.trackingNumber) && <> · Tracking no. <strong className="select-all">{order.trackingNumber}</strong></>}
          </span>
          {order.trackingNumber && isLink(order.trackingNumber) && <a href={order.trackingNumber} target="_blank" rel="noopener noreferrer" className="btn btn-dark btn-sm">Track shipment</a>}
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <section className="card p-6">
          <ul className="divide-y divide-line">
            {order.items.map((i) => (
              <li key={i.id} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                {(() => {
                  const pic = <span className="relative block h-24 w-20 shrink-0 overflow-hidden rounded-sm bg-cream">{i.image && <Image src={i.image} alt={i.name} fill sizes="80px" className="object-cover" />}</span>;
                  return i.product ? <Link href={`/products/${i.product.slug}`} title="Open this product" className="shrink-0 transition-opacity hover:opacity-80">{pic}</Link> : pic;
                })()}
                <div className="flex-1 text-sm">
                  {i.product ? <Link href={`/products/${i.product.slug}`} className="font-medium hover:text-rose">{i.name}</Link> : <span className="font-medium">{i.name}</span>}
                  <p className="text-muted">{i.variantName} × {i.quantity}</p>
                </div>
                <div className="text-right text-sm font-semibold">{formatINR(i.price * i.quantity)}{i.mrp > i.price && <p className="text-xs font-normal text-muted line-through">{formatINR(i.mrp * i.quantity)}</p>}</div>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-6">
          <section className="card space-y-2.5 p-6 text-sm">
            <h3 className="mb-1 font-serif text-lg font-semibold">Payment</h3>
            <div className="flex justify-between"><span className="text-muted">Subtotal</span><span>{formatINR(order.subtotal)}</span></div>
            {order.discount > 0 && <div className="flex justify-between"><span className="text-muted">Coupon {order.couponCode}</span><span className="text-berry">−{formatINR(order.discount)}</span></div>}
            <div className="flex justify-between"><span className="text-muted">Shipping</span><span>{order.shipping ? formatINR(order.shipping) : "Free"}</span></div>
            {giftBoxCountOf(order) > 0 && <div className="flex justify-between"><span className="text-muted">{giftBoxCountOf(order) > 1 ? `Gift boxes (${giftBoxCountOf(order)}) & notes` : "Gift box & note"}</span><span>{order.giftFee ? formatINR(order.giftFee) : "Free"}</span></div>}
            <div className="flex justify-between border-t border-line pt-3 text-base font-semibold"><span>Total</span><span>{formatINR(order.total)}</span></div>
            <p className="pt-1 text-xs text-muted">{order.paymentStatus === "REFUNDED" ? "Refunded in full" : order.paymentStatus === "PARTIALLY_REFUNDED" ? `Paid online · ${formatINR(order.refundedAmount)} refunded` : paid ? "Paid online" : "Awaiting payment"}</p>
            {order.paymentMethod === "ONLINE" && order.status !== "CANCELLED" && (order.paymentStatus === "UNPAID" || order.paymentStatus === "FAILED") && (
              <div className="flex flex-wrap pt-2"><PayNowButton orderId={order.id} label={`Pay ${formatINR(order.total)}`} className="btn btn-dark btn-sm" /></div>
            )}
          </section>
          <section className="card p-6 text-sm">
            <h3 className="mb-2 font-serif text-lg font-semibold">Delivering to</h3>
            <p className="leading-relaxed text-muted">{a.name}<br />{a.line1}{a.line2 && `, ${a.line2}`}<br />{a.city}, {a.state} {a.pincode}<br />{a.phone}</p>
          </section>
          {giftBoxCountOf(order) > 0 && (
            <section className="card p-6 text-sm">
              <h3 className="mb-2 flex items-center gap-2 font-serif text-lg font-semibold"><Gift size={17} className="text-rose" /> {giftBoxWord(giftBoxCountOf(order))}</h3>
              <ul className="space-y-2 text-muted">
                {orderGiftBoxes(order).map((b, i) => (
                  <li key={i}>{giftBoxCountOf(order) > 1 && <span className="font-medium text-ink">Box {i + 1}{b.for ? ` · ${b.for}` : ""}: </span>}{b.note ? <>Your note: <em>“{b.note}”</em></> : "Packed in our gift box."}</li>
                ))}
              </ul>
            </section>
          )}
          {(order.returns.length > 0 || returnable || order.status === "DELIVERED") && (
            <section className="card space-y-4 p-6 text-sm">
              <h3 className="font-serif text-lg font-semibold">Returns &amp; refunds</h3>
              {order.returns.map((r) => (
                <div key={r.id} className="space-y-3 border-t border-line pt-4 first:border-0 first:pt-0">
                  <div className="flex items-center justify-between gap-3">
                    <div><p className="font-medium">{r.number}</p><p className="text-xs text-muted">{REASON_LABEL[r.reason]}</p></div>
                    <ReturnStatusBadge status={r.status} />
                  </div>
                  {r.refundAmount > 0 && <p className="bg-cream p-3 text-xs">Refunded <strong>{formatINR(r.refundAmount)}</strong> to your original payment method. It can take 5 to 7 working days to appear.</p>}
                  <ReturnTimeline events={r.events} />
                </div>
              ))}
              {returnable && (
                <>
                  <p className="text-xs text-muted">Received a damaged, defective or wrong item? You can report it until {formatDate(returnDeadline(order))}.</p>
                  <ReturnRequestForm orderId={order.id} items={order.items.map((i) => ({ id: i.id, name: i.name, variantName: i.variantName, quantity: i.quantity, price: i.price }))} />
                </>
              )}
              {!returnable && order.returns.length === 0 && <p className="text-xs text-muted">The 7-day window to report a problem for this order has ended.</p>}
            </section>
          )}
          <div className="flex flex-wrap items-start gap-3">
            {paid ? <Link href={`/account/orders/${order.id}/invoice`} target="_blank" className="btn btn-line btn-sm">Invoice</Link> : null}
            {canCancel && <CancelOrderButton orderId={order.id} />}
          </div>
        </div>
      </div>
    </div>
  );
}
