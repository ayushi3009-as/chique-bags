import { z } from "zod";
import { prisma } from "@/lib/db";
import { adminGuard, fail, ok, parseBody } from "@/lib/api";
import { applyBulkUpdate, planBulkUpdate } from "@/lib/bulk-orders";
import { csvCell, readOrderCsv } from "@/lib/order-csv";

export const dynamic = "force-dynamic";

const schema = z.object({
  csv: z.string().min(1, "The file is empty.").max(500_000, "This file is too big."),
  // false: only check the file and show what would change. true: make the changes.
  apply: z.boolean(),
});

/** Checks the uploaded sheet (apply: false) or applies it (apply: true). */
export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const parsed = await parseBody(req, schema);
  if ("error" in parsed) return parsed.error;

  const read = readOrderCsv(parsed.data.csv);
  if (!read.ok) return fail(read.error, 400);

  if (!parsed.data.apply) {
    const { results } = await planBulkUpdate(read.rows);
    return ok({ results });
  }
  const { results, report } = await applyBulkUpdate(read.rows);
  return ok({ results, report });
}

/** The sheet to fill in. With ?orders=ready it already lists the orders that are waiting to be packed or shipped. */
export async function GET(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  const ready = new URL(req.url).searchParams.get("orders") === "ready";

  const header = ["Order number", "Status", "Courier", "Tracking number", "Customer (for your reference, not read)"];
  const lines = [header.map(csvCell).join(",")];
  if (ready) {
    const orders = await prisma.order.findMany({
      where: { OR: [{ status: "CONFIRMED" }, { status: "PROCESSING" }, { status: "PENDING", paymentMethod: "COD" }] },
      orderBy: { createdAt: "asc" },
      select: { orderNumber: true, customerName: true, courier: true, trackingNumber: true },
      take: 300,
    });
    // The Status cell is left empty on purpose: marking an order Shipped emails the customer, so it is always typed by a person.
    for (const o of orders) lines.push([o.orderNumber, "", o.courier ?? "", o.trackingNumber ?? "", o.customerName].map(csvCell).join(","));
  }
  // A byte-order mark makes Excel open names and symbols correctly.
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${ready ? "orders-to-update" : "order-update-sheet"}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
