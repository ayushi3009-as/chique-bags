import Link from "next/link";
import BulkOrderUpdate from "@/components/admin/BulkOrderUpdate";
import { PageHead } from "@/components/admin/ui";
import { prisma } from "@/lib/db";

export const metadata = { title: "Update orders from a CSV file" };
export const dynamic = "force-dynamic";

export default async function BulkUpdatePage() {
  const waiting = await prisma.order.count({ where: { OR: [{ status: "CONFIRMED" }, { status: "PROCESSING" }, { status: "PENDING", paymentMethod: "COD" }] } });
  return (
    <>
      <PageHead title="Update orders from a CSV file" subtitle="Change the status, courier and tracking number of many orders at once" action={<Link href="/admin/orders" className="btn btn-line btn-sm">Back to orders</Link>} />
      <div className="max-w-4xl">
        <BulkOrderUpdate waiting={waiting} />
      </div>
    </>
  );
}
