import type { Order, OrderItem } from "@prisma/client";
import { PrintButton } from "@/components/store/AccountForms";
import { giftBoxCountOf } from "@/lib/gift";
import { computeGst, money, rupeesInWords } from "@/lib/gst";
import type { Settings } from "@/lib/settings";
import { formatDate } from "@/lib/utils";

/**
 * Printable invoice, used by the customer account and the admin panel. It carries the seller's GST details (registered
 * name, address, GSTIN). Prices already include GST: once a GST rate is set in Settings it also splits each line into
 * taxable value and CGST + SGST (customer in the seller's state) or IGST; until then it shows what the customer paid.
 */
/** Unit of measurement printed beside the quantity (required on a GST invoice): every item is sold by the piece. */
const UNIT = "Piece (PCS)";

export default function Invoice({
  order,
  settings,
  invoiceNumber,
  invoiceDate,
  showPrint = true,
}: {
  order: Order & { items: OrderItem[] };
  settings: Settings;
  invoiceNumber: string;
  invoiceDate: Date;
  /** The monthly bundle has one print button for all invoices, so it hides this one. */
  showPrint?: boolean;
}) {
  const a = order.shippingAddress as Record<string, string>;
  const g = computeGst(order, settings);
  const taxSplit = g.rate > 0;
  const half = g.rate / 2;
  const hsn = settings.hsnCode.trim();
  const rupees = (n: number) => `₹${money(n * 100)}`;
  const th = "px-2 py-2.5 text-xs font-medium uppercase tracking-wider text-muted";
  const contact = [settings.contactEmail, settings.contactPhone].filter(Boolean).join(" · ");
  const sellerAddress = settings.taxAddress.trim() || settings.address;
  const registeredName = settings.taxName.trim();
  const showRegistered = registeredName && registeredName.toLowerCase() !== (settings.legalName || "").trim().toLowerCase();
  const isTaxInvoice = Boolean(settings.gstin) && taxSplit;
  // Every bag is handmade, and the invoice says so under each product name.
  const handcrafted = <span className="block text-xs text-muted">Handcrafted</span>;

  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-sm sm:p-10 print:p-0">
      {showPrint && <div className="no-print mb-8 flex justify-end"><PrintButton /></div>}

      <div className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-ink pb-6">
        <div>
          <p className="font-serif text-3xl font-medium uppercase tracking-[0.25em]">{settings.legalName || "Chique Bags"}</p>
          <p className="mt-2 max-w-sm leading-relaxed text-muted">
            {showRegistered && <>{registeredName}{settings.gstin && " (Proprietor)"}<br /></>}
            {sellerAddress}
            {contact && <><br />{contact}</>}
          </p>
          {settings.gstin && <p className="mt-2 font-medium">GSTIN: {settings.gstin}</p>}
        </div>
        <div className="text-right">
          <p className="eyebrow">{isTaxInvoice ? "Tax invoice" : "Invoice"}</p>
          <p className="mt-1 text-lg font-semibold">{invoiceNumber}</p>
          <p className="text-muted">Date: {formatDate(invoiceDate)}</p>
          <p className="text-muted">Order: {order.orderNumber}</p>
        </div>
      </div>

      <div className={`grid gap-6 py-6 ${settings.gstin ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <div><p className="eyebrow mb-1">Billed to</p><p className="leading-relaxed">{order.customerName}<br />{order.customerEmail && <>{order.customerEmail}<br /></>}{order.customerPhone}</p></div>
        <div><p className="eyebrow mb-1">Shipped to</p><p className="leading-relaxed">{a.name}<br />{a.line1}{a.line2 && `, ${a.line2}`}<br />{a.city}, {a.state} {a.pincode}</p></div>
        {settings.gstin && (
          <div>
            <p className="eyebrow mb-1">Place of supply</p>
            <p className="leading-relaxed">{g.placeOfSupply || "–"}{taxSplit && <><br /><span className="text-muted">{g.intraState ? "Intra-state (CGST + SGST)" : "Inter-state (IGST)"}</span></>}</p>
          </div>
        )}
      </div>

      <div className="overflow-x-auto print:overflow-visible">
        {/* On screen the table scrolls sideways on a phone; printed, it shrinks to fit the page so no column is cut off. */}
        <table className={`w-full print:min-w-0 print:text-xs ${taxSplit ? "min-w-[720px]" : "min-w-[540px]"}`}>
          <thead>
            <tr className="border-y border-line text-left">
              <th className={th}>Item</th>
              {hsn && <th className={th}>HSN</th>}
              <th className={`${th} text-center`}>Qty</th>
              <th className={th}>Unit</th>
              {taxSplit ? (
                <>
                  <th className={`${th} text-right`}>Taxable value</th>
                  {g.intraState ? <><th className={`${th} text-right`}>CGST {half}%</th><th className={`${th} text-right`}>SGST {half}%</th></> : <th className={`${th} text-right`}>IGST {g.rate}%</th>}
                </>
              ) : (
                <th className={`${th} text-right`}>Price</th>
              )}
              <th className={`${th} text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {taxSplit
              ? g.lines.map((l, i) => {
                  const c = l.tax / 2; // exact: the line's tax is always an even number of paise
                  const gift = l.description === "Gift box and note card";
                  return (
                    <tr key={i} className="border-b border-line">
                      <td className="px-2 py-3">{l.description}{!gift && handcrafted}</td>
                      {hsn && <td className="px-2 py-3 text-muted">{hsn}</td>}
                      <td className="px-2 py-3 text-center">{l.quantity}</td>
                      <td className="px-2 py-3 text-muted">{UNIT}</td>
                      <td className="px-2 py-3 text-right">{money(l.taxable)}</td>
                      {g.intraState ? <><td className="px-2 py-3 text-right">{money(c)}</td><td className="px-2 py-3 text-right">{money(c)}</td></> : <td className="px-2 py-3 text-right">{money(l.tax)}</td>}
                      <td className="px-2 py-3 text-right font-medium">{gift && l.total === 0 ? "Free" : money(l.total)}</td>
                    </tr>
                  );
                })
              : (
                <>
                  {order.items.map((i) => (
                    <tr key={i.id} className="border-b border-line">
                      <td className="px-2 py-3">{i.name}{i.variantName && <span className="text-muted"> ({i.variantName})</span>}{handcrafted}</td>
                      {hsn && <td className="px-2 py-3 text-muted">{hsn}</td>}
                      <td className="px-2 py-3 text-center">{i.quantity}</td>
                      <td className="px-2 py-3 text-muted">{UNIT}</td>
                      <td className="px-2 py-3 text-right">{rupees(i.price)}</td>
                      <td className="px-2 py-3 text-right font-medium">{rupees(i.price * i.quantity)}</td>
                    </tr>
                  ))}
                  {giftBoxCountOf(order) > 0 && (
                    <tr className="border-b border-line">
                      <td className="px-2 py-3">Gift box and note card</td>
                      {hsn && <td className="px-2 py-3 text-muted">{hsn}</td>}
                      <td className="px-2 py-3 text-center">{giftBoxCountOf(order)}</td>
                      <td className="px-2 py-3 text-muted">{UNIT}</td>
                      <td className="px-2 py-3 text-right">{order.giftFee > 0 ? rupees(order.giftFee / giftBoxCountOf(order)) : "Free"}</td>
                      <td className="px-2 py-3 text-right font-medium">{order.giftFee > 0 ? rupees(order.giftFee) : "Free"}</td>
                    </tr>
                  )}
                </>
              )}
          </tbody>
        </table>
      </div>

      <dl className="ml-auto mt-6 w-full max-w-xs space-y-2">
        {taxSplit ? (
          <>
            <div className="flex justify-between"><dt className="text-muted">Taxable value</dt><dd>₹{money(g.taxable)}</dd></div>
            {g.intraState ? (
              <>
                <div className="flex justify-between"><dt className="text-muted">CGST ({half}%)</dt><dd>₹{money(g.cgst)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">SGST ({half}%)</dt><dd>₹{money(g.sgst)}</dd></div>
              </>
            ) : (
              <div className="flex justify-between"><dt className="text-muted">IGST ({g.rate}%)</dt><dd>₹{money(g.igst)}</dd></div>
            )}
            {order.discount > 0 && <div className="flex justify-between text-muted"><dt>Coupon{order.couponCode ? ` (${order.couponCode})` : ""}</dt><dd>−{rupees(order.discount)} (already deducted above)</dd></div>}
          </>
        ) : (
          order.discount > 0 && <div className="flex justify-between"><dt className="text-muted">Coupon{order.couponCode ? ` (${order.couponCode})` : ""}</dt><dd>−{rupees(order.discount)}</dd></div>
        )}
        <div className="flex justify-between"><dt className="text-muted">Shipping</dt><dd>{order.shipping > 0 ? rupees(order.shipping) : "Free"}</dd></div>
        <div className="flex justify-between border-t border-ink pt-3 text-base font-semibold"><dt>Total</dt><dd>{rupees(order.total)}</dd></div>
        {order.refundedAmount > 0 && <div className="flex justify-between text-berry"><dt>Refunded</dt><dd>−{rupees(order.refundedAmount)}</dd></div>}
      </dl>

      <p className="mt-6 text-sm"><span className="text-muted">Amount in words:</span> {rupeesInWords(order.total)}</p>

      <div className="mt-10 grid gap-4 border-t border-line pt-4 text-xs leading-relaxed text-muted sm:grid-cols-2">
        <p>
          Payment: paid online ({order.paymentStatus.toLowerCase().replace("_", " ")}){order.razorpayPaymentId ? ` · Ref ${order.razorpayPaymentId}` : ""}.
          <br />{settings.gstin ? "Prices include GST. Tax payable on reverse charge: No." : "All prices include taxes."}
        </p>
        <p className="sm:text-right">This is a computer-generated invoice and does not require a signature.</p>
      </div>
    </div>
  );
}
