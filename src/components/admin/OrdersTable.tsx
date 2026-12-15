"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import StatusBadge from "@/components/store/StatusBadge";

export type OrderRow = {
  id: string;
  orderNumber: string;
  needsAttention: boolean;
  customerName: string;
  customerEmail: string;
  date: string;
  items: number;
  payment: string;
  status: string;
  total: string;
  /** Can be moved to Packing from this list. */
  canPack: boolean;
};

const th = "px-5 py-3.5 font-semibold";
const td = "px-5 py-3.5 align-middle";

export default function OrdersTable({ orders }: { orders: OrderRow[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const selectable = orders.filter((o) => o.canPack);
  const chosen = selectable.filter((o) => picked.has(o.id));
  const allChosen = selectable.length > 0 && chosen.length === selectable.length;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setPicked(allChosen ? new Set() : new Set(selectable.map((o) => o.id)));

  async function pack() {
    if (!chosen.length) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/admin/orders/bulk", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: chosen.map((o) => o.id), status: "PROCESSING" }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {
      const n: number = data.updated ?? 0;
      const skipped: number = data.skipped ?? 0;
      setMsg({ ok: true, text: `${n} order${n === 1 ? "" : "s"} moved to Packing.${skipped ? ` ${skipped} could not be moved because their status had changed.` : ""}` });
      setPicked(new Set());
      router.refresh();
    } else setMsg({ ok: false, text: data.error ?? "Could not update the orders" });
  }

  return (
    <>
      {(chosen.length > 0 || msg) && (
        <div className="mb-4 flex flex-wrap items-center gap-3 border border-line bg-cream px-4 py-3 text-sm" role="status">
          {chosen.length > 0 && (
            <>
              <span className="font-semibold">{chosen.length} selected</span>
              <button type="button" className="btn btn-dark btn-sm" disabled={busy} onClick={pack}>{busy ? "Updating…" : "Move to Packing"}</button>
              <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => setPicked(new Set())}>Clear</button>
            </>
          )}
          {msg && <span className={`font-medium ${msg.ok ? "text-emerald-700" : "text-berry"}`}>{msg.text}</span>}
        </div>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
              <th className="w-12 px-5 py-3.5">
                <input type="checkbox" aria-label="Select all orders that can be packed" className="h-4 w-4 accent-[#241f1a]" checked={allChosen} disabled={selectable.length === 0} onChange={toggleAll} />
              </th>
              {["Order", "Customer", "Date", "Items", "Payment", "Status", "Total"].map((h) => <th key={h} className={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => (
              <tr key={o.id} className={`hover:bg-cream ${picked.has(o.id) ? "bg-cream" : ""}`}>
                <td className={td}>
                  <input
                    type="checkbox"
                    aria-label={`Select order ${o.orderNumber}`}
                    title={o.canPack ? undefined : "Only confirmed orders can be moved to Packing"}
                    className="h-4 w-4 accent-[#241f1a] disabled:opacity-30"
                    checked={picked.has(o.id)}
                    disabled={!o.canPack}
                    onChange={() => toggle(o.id)}
                  />
                </td>
                <td className={td}><Link href={`/admin/orders/${o.id}`} className="font-semibold hover:text-rose">{o.orderNumber}</Link>{o.needsAttention && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[0.65rem] font-bold text-amber-800">ATTENTION</span>}</td>
                <td className={td}>{o.customerName}<br /><span className="text-xs text-muted">{o.customerEmail || "no email"}</span></td>
                <td className={`${td} text-muted`}>{o.date}</td>
                <td className={td}>{o.items}</td>
                <td className={`${td} text-xs ${o.payment.includes("refunded") ? "font-semibold text-red-700" : ""}`}>{o.payment}</td>
                <td className={td}><StatusBadge status={o.status} /></td>
                <td className={`${td} font-semibold`}>{o.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted">No orders found.</p>}
      </div>
    </>
  );
}
