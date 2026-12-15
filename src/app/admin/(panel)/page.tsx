import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Kpi, PageHead, Table, Td } from "@/components/admin/ui";
import DashboardRangePicker from "@/components/admin/DashboardRangePicker";
import SalesChart from "@/components/admin/SalesChart";
import StatusBadge from "@/components/store/StatusBadge";
import { buildSeries, resolveRange } from "@/lib/dashboard-range";
import { prisma } from "@/lib/db";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const SOLD = ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"] as const;

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const now = new Date();
  const range = resolveRange(await searchParams, now);
  const today = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  const [revenue, orderCount, customers, products, inRange, recent, attention, toShip, lowStock] = await Promise.all([
    prisma.order.aggregate({ where: { status: { in: [...SOLD] } }, _sum: { total: true } }),
    prisma.order.count({ where: { status: { in: [...SOLD] } } }),
    prisma.user.count({ where: { role: "CUSTOMER" } }),
    prisma.product.count({ where: { isActive: true } }),
    prisma.order.findMany({ where: { status: { in: [...SOLD] }, createdAt: { gte: range.start, lt: range.end } }, select: { total: true, createdAt: true } }),
    prisma.order.findMany({ orderBy: { createdAt: "desc" }, take: 6, include: { items: true }, where: { NOT: { status: "PENDING" } } }),
    prisma.order.findMany({ where: { needsAttention: true }, select: { id: true, orderNumber: true, notes: true } }),
    prisma.order.count({ where: { status: { in: ["CONFIRMED", "PROCESSING"] } } }),
    prisma.productVariant.findMany({ where: { stock: { lte: 3 }, product: { isActive: true } }, include: { product: { select: { id: true, name: true } } }, orderBy: { stock: "asc" }, take: 6 }),
  ]);

  const pendingReturns = await prisma.returnRequest.count({ where: { status: "REQUESTED" } });

  const points = buildSeries(range, inRange);
  const rangeSales = inRange.reduce((n, o) => n + o.total, 0);
  const todays = inRange.filter((o) => o.createdAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === today);

  return (
    <>
      <PageHead title="Dashboard" subtitle="How the store is doing" />

      {pendingReturns > 0 && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border border-gold/50 bg-blush p-5 text-sm">
          <p className="font-medium">{pendingReturns} return request{pendingReturns > 1 ? "s" : ""} waiting for your review</p>
          <Link href="/admin/returns?status=REQUESTED" className="btn btn-dark btn-sm">Review</Link>
        </div>
      )}

      {attention.length > 0 && (
        <div className="mb-6 rounded-sm border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={18} /> {attention.length} order{attention.length > 1 ? "s need" : " needs"} your attention</p>
          <ul className="mt-2 space-y-1">
            {attention.map((o) => <li key={o.id}><Link href={`/admin/orders/${o.id}`} className="font-medium underline">{o.orderNumber}</Link>: {o.notes}</li>)}
          </ul>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Total revenue" value={formatINR(revenue._sum.total ?? 0)} hint="Confirmed orders, all time" />
        <Kpi label="Orders" value={String(orderCount)} hint={`${toShip} waiting to be shipped`} />
        <Kpi label="Customers" value={String(customers)} />
        <Kpi label="Live products" value={String(products)} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="card p-6">
          <div className="mb-4 flex items-end justify-between">
            <h2 className="font-serif text-xl font-semibold">{range.title}</h2>
            <p className="text-right text-sm text-muted">Total: <strong className="text-ink">{formatINR(rangeSales)}</strong> · {inRange.length} order{inRange.length === 1 ? "" : "s"}{range.to === today && <><br />Today: <strong className="text-ink">{formatINR(todays.reduce((n, o) => n + o.total, 0))}</strong> · {todays.length} order{todays.length === 1 ? "" : "s"}</>}</p>
          </div>
          <DashboardRangePicker range={range} today={today} />
          <SalesChart data={points} />
        </section>

        <section className="card p-6">
          <h2 className="font-serif text-xl font-semibold">Running low</h2>
          {lowStock.length === 0 ? (
            <p className="mt-4 text-sm text-muted">All colours are well stocked.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line text-sm">
              {lowStock.map((v) => (
                <li key={v.id} className="flex items-center justify-between py-3">
                  <Link href={`/admin/products/${v.product.id}`} className="hover:text-rose">{v.product.name} <span className="text-muted">· {v.name}</span></Link>
                  <span className={`font-semibold ${v.stock === 0 ? "text-berry" : "text-amber-700"}`}>{v.stock === 0 ? "Sold out" : `${v.stock} left`}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-6">
        <div className="mb-3 flex items-end justify-between"><h2 className="font-serif text-xl font-semibold">Latest orders</h2><Link href="/admin/orders" className="text-sm font-semibold underline underline-offset-4">View all</Link></div>
        <Table head={["Order", "Customer", "Date", "Status", "Total"]} empty={recent.length === 0 ? "No orders yet." : undefined}>
          {recent.map((o) => (
            <tr key={o.id} className="hover:bg-cream">
              <Td><Link href={`/admin/orders/${o.id}`} className="font-semibold hover:text-rose">{o.orderNumber}</Link></Td>
              <Td>{o.customerName}</Td>
              <Td className="text-muted">{formatDate(o.createdAt)}</Td>
              <Td><StatusBadge status={o.status} /></Td>
              <Td className="font-semibold">{formatINR(o.total)}</Td>
            </tr>
          ))}
        </Table>
      </section>
    </>
  );
}
