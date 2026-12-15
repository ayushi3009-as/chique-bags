import Link from "next/link";
import type { Prisma } from "@prisma/client";
import BillsPicker from "@/components/admin/BillsPicker";
import OrdersTable from "@/components/admin/OrdersTable";
import { PageHead, Pager } from "@/components/admin/ui";
import { prisma } from "@/lib/db";
import { formatDate, formatINR, ORDER_STATUS_LABEL } from "@/lib/utils";

export const metadata = { title: "Orders" };
export const dynamic = "force-dynamic";
const PAGE = 20;

export default async function AdminOrders({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const { q = "", status = "", page: p } = await searchParams;
  const page = Math.max(1, Number(p) || 1);
  const where: Prisma.OrderWhereInput = {
    // Online orders that were never paid are abandoned checkouts: keep them out unless asked for.
    ...(status ? { status: status as never } : { NOT: { status: "PENDING", paymentMethod: "ONLINE" } }),
    ...(q && { OR: [{ orderNumber: { contains: q, mode: "insensitive" } }, { customerName: { contains: q, mode: "insensitive" } }, { customerEmail: { contains: q, mode: "insensitive" } }, { customerPhone: { contains: q } }] }),
  };
  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({ where, orderBy: { createdAt: "desc" }, include: { items: { select: { quantity: true } } }, skip: (page - 1) * PAGE, take: PAGE }),
  ]);
  const base = `/admin/orders?${new URLSearchParams({ ...(q && { q }), ...(status && { status }) }).toString()}`;

  return (
    <>
      <PageHead title="Orders" subtitle={`${total} order${total === 1 ? "" : "s"}`} action={<Link href="/admin/orders/bulk-update" className="btn btn-dark btn-sm">Update orders from a CSV file</Link>} />
      <details className="mb-5">
        <summary className="btn btn-line btn-sm inline-flex cursor-pointer list-none">Download bills for accounting</summary>
        <div className="mt-3"><BillsPicker /></div>
      </details>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <form className="min-w-[240px] max-w-sm flex-1"><input name="q" defaultValue={q} placeholder="Search number, name, email, phone" className="input" aria-label="Search orders" />{status && <input type="hidden" name="status" value={status} />}</form>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          <Link href={q ? `/admin/orders?q=${encodeURIComponent(q)}` : "/admin/orders"} className="chip" data-active={!status}>All</Link>
          {Object.entries(ORDER_STATUS_LABEL).map(([k, label]) => (
            <Link key={k} href={`/admin/orders?status=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className="chip" data-active={status === k}>{label}</Link>
          ))}
        </div>
      </div>
      <OrdersTable
        orders={orders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          needsAttention: o.needsAttention,
          customerName: o.customerName,
          customerEmail: o.customerEmail ?? "",
          date: formatDate(o.createdAt),
          items: o.items.reduce((n, i) => n + i.quantity, 0),
          payment: o.paymentStatus.toLowerCase().replace("_", " "),
          status: o.status,
          total: formatINR(o.total),
          // Same rule the server applies: confirmed orders, or cash-on-delivery orders not yet confirmed.
          canPack: o.status === "CONFIRMED" || (o.status === "PENDING" && o.paymentMethod === "COD"),
        }))}
      />
      <Pager page={page} pages={Math.ceil(total / PAGE)} base={base.endsWith("?") ? "/admin/orders" : base} />
    </>
  );
}
