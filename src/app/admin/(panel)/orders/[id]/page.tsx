import { giftBoxCountOf, orderGiftBoxes } from "@/lib/gift";
import SyncPaymentButton from "@/components/admin/SyncPaymentButton";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Gift } from "lucide-react";
import OrderControls from "@/components/admin/OrderControls";
import OrderDetailsEditor from "@/components/admin/OrderDetailsEditor";
import ReturnRequestForm from "@/components/store/ReturnRequestForm";
import { ReturnStatusBadge } from "@/components/store/ReturnTimeline";
import { REASON_LABEL, refundBlockedReason } from "@/lib/returns";
import StatusBadge from "@/components/store/StatusBadge";
import { prisma } from "@/lib/db";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata = { title: "Order" };
export const dynamic = "force-dynamic";

export default async function AdminOrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await prisma.order.findUnique({ where: { id }, include: { items: { include: { product: { select: { slug: true } } } }, user: { select: { id: true } }, returns: { orderBy: { createdAt: "desc" } } } });
  if (!order) notFound();
  const a = order.shippingAddress as Record<string, string>;

  return (
    <>
      <Link href="/admin/orders" className="text-sm font-medium text-muted hover:text-rose">← Orders</Link>
      <div className="mb-8 mt-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold">{order.orderNumber}</h1>
          <p className="text-sm text-muted">{formatDate(order.createdAt, true)}</p>
        </div>
        <div className="flex items-center gap-3"><StatusBadge status={order.status} /><Link href={`/admin/orders/${order.id}/invoice`} target="_blank" className="btn btn-line btn-sm">Invoice</Link></div>
      </div>

      {order.needsAttention && order.notes && <p className="mb-6 flex items-start gap-2 rounded-sm border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle size={18} className="mt-0.5 shrink-0" /> {order.notes}</p>}

      {giftBoxCountOf(order) > 0 && (
        <section className="mb-6 rounded-sm border border-rose-soft bg-blush p-5 text-sm">
          <p className="flex items-center gap-2 font-semibold text-berry"><Gift size={18} /> {giftBoxCountOf(order) > 1 ? `Pack in ${giftBoxCountOf(order)} gift boxes, one note card for each` : "Pack this order in a gift box"}</p>
          <ul className="mt-2 space-y-2">
            {orderGiftBoxes(order).map((b, i) => (
              <li key={i} className="whitespace-pre-wrap text-base leading-relaxed">
                {giftBoxCountOf(order) > 1 && <span className="font-semibold">Box {i + 1}{b.for ? `: ${b.for}` : ""}. </span>}
                {b.note ? <>Note card: <em>“{b.note}”</em></> : <span className="text-muted">No note was written.</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="mb-4 font-serif text-lg font-semibold">Items</h2>
            <ul className="divide-y divide-line">
              {order.items.map((i) => (
                <li key={i.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                  {/* The picture and the name open the product's page in the shop, in a new tab. */}
                  {(() => {
                    const pic = <span className="relative block h-16 shrink-0 overflow-hidden rounded-sm bg-cream" style={{ width: 52 }}>{i.image && <Image src={i.image} alt={i.name} fill sizes="52px" className="object-cover" />}</span>;
                    return i.product ? <Link href={`/products/${i.product.slug}`} target="_blank" title="Open this product" className="shrink-0 transition-opacity hover:opacity-80">{pic}</Link> : pic;
                  })()}
                  <div className="flex-1 text-sm"><p className="font-medium">{i.product ? <Link href={`/products/${i.product.slug}`} target="_blank" className="hover:text-berry">{i.name}</Link> : i.name}</p><p className="text-muted">{i.variantName} × {i.quantity} · {formatINR(i.price)} each</p></div>
                  <span className="font-semibold">{formatINR(i.price * i.quantity)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-5 space-y-2 border-t border-line pt-4 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{formatINR(order.subtotal)}</dd></div>
              {order.discount > 0 && <div className="flex justify-between"><dt className="text-muted">Coupon {order.couponCode}</dt><dd>−{formatINR(order.discount)}</dd></div>}
              <div className="flex justify-between"><dt className="text-muted">Shipping</dt><dd>{order.shipping ? formatINR(order.shipping) : "Free"}</dd></div>
              {giftBoxCountOf(order) > 0 && <div className="flex justify-between"><dt className="text-muted">{giftBoxCountOf(order) > 1 ? `Gift boxes (${giftBoxCountOf(order)}) & notes` : "Gift box & note"}</dt><dd>{order.giftFee ? formatINR(order.giftFee) : "Free"}</dd></div>}
              <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd>{formatINR(order.total)}</dd></div>
            </dl>
          </section>
          <section className="card space-y-4 p-6">
            <h2 className="font-serif text-lg font-semibold">Returns &amp; refunds</h2>
            {order.refundedAmount > 0 && <p className="bg-red-50 p-3 text-sm text-red-800">Refunded so far: <strong>{formatINR(order.refundedAmount)}</strong> of {formatINR(order.total)}</p>}
            {order.returns.length > 0 ? (
              <ul className="divide-y divide-line text-sm">
                {order.returns.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                    <Link href={`/admin/returns/${r.id}`} className="font-medium hover:text-berry">{r.number} <span className="font-normal text-muted">· {REASON_LABEL[r.reason]}</span></Link>
                    <ReturnStatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">No returns on this order.</p>}
            {order.paymentStatus !== "UNPAID" && order.paymentStatus !== "FAILED" && order.paymentStatus !== "REFUNDED" && refundBlockedReason(order.status) && (
              <p className="bg-blush p-3 text-sm font-medium text-berry">{refundBlockedReason(order.status)}</p>
            )}
            {order.paymentStatus !== "UNPAID" && order.paymentStatus !== "FAILED" && order.paymentStatus !== "REFUNDED" && !refundBlockedReason(order.status) && (
              <ReturnRequestForm mode="admin" orderId={order.id} items={order.items.map((i) => ({ id: i.id, name: i.name, variantName: i.variantName, quantity: i.quantity, price: i.price }))} />
            )}
          </section>
          <OrderDetailsEditor id={order.id} customerName={order.customerName} customerPhone={order.customerPhone} address={{ name: a.name ?? "", phone: a.phone ?? "", line1: a.line1 ?? "", line2: a.line2 ?? "", city: a.city ?? "", state: a.state ?? "", pincode: a.pincode ?? "" }} internalNotes={order.internalNotes ?? ""} />
          <OrderControls id={order.id} status={order.status} courier={order.courier} trackingNumber={order.trackingNumber} needsAttention={order.needsAttention} awaitingPayment={order.status === "PENDING" && order.paymentMethod === "ONLINE"} />
        </div>

        <div className="space-y-6">
          <section className="card space-y-1 p-6 text-sm">
            <h2 className="mb-2 font-serif text-lg font-semibold">Customer</h2>
            <p className="font-medium">{order.customerName}</p>
            <p className="text-muted">{order.customerEmail || "No email given"}</p>
            <p className="text-muted">{order.customerPhone}</p>
          </section>
          <section className="card p-6 text-sm">
            <h2 className="mb-2 font-serif text-lg font-semibold">Ship to</h2>
            <p className="leading-relaxed text-muted">{a.name}<br />{a.line1}{a.line2 && `, ${a.line2}`}<br />{a.city}, {a.state} {a.pincode}<br />{a.phone}</p>
          </section>
          <section className="card space-y-1 p-6 text-sm">
            <h2 className="mb-2 font-serif text-lg font-semibold">Payment</h2>
            <p>Online (Razorpay)</p>
            <p className={order.refundedAmount > 0 ? "font-semibold text-red-700" : "text-muted"}>Status: {order.paymentStatus.toLowerCase().replace("_", " ")}{order.paidAt && ` · ${formatDate(order.paidAt, true)}`}</p>
            {order.razorpayPaymentId && (
              <p className="break-all text-xs text-muted">
                Payment ID: {order.razorpayPaymentId}
                {!order.razorpayPaymentId.startsWith("sim_") && <> · <a className="underline" target="_blank" rel="noreferrer" href={`https://dashboard.razorpay.com/app/payments/${order.razorpayPaymentId}`}>View at Razorpay</a></>}
              </p>
            )}
            {order.refundedAmount > 0 && <p className="text-xs text-muted">Refunded: {formatINR(order.refundedAmount)}</p>}
            {order.paymentMethod === "ONLINE" && order.status !== "CANCELLED" && (order.paymentStatus === "UNPAID" || order.paymentStatus === "FAILED") && <SyncPaymentButton orderId={order.id} />}
          </section>
        </div>
      </div>
    </>
  );
}
