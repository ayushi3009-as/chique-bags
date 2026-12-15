import type { Prisma } from "@prisma/client";
import { inBackground } from "@/lib/background";
import { prisma } from "@/lib/db";
import { sendOrderDelivered, sendOrderShipped } from "@/lib/emails";
import { type BulkStatus, type CsvRow, looksLikeExcelDamage, readStatus } from "@/lib/order-csv";
import { ORDER_STATUS_LABEL } from "@/lib/utils";

export type RowOutcome = "update" | "same" | "problem";

/** What the admin sees for one row of the file. */
export interface RowResult {
  line: number;
  orderNumber: string;
  customer: string;
  outcome: RowOutcome;
  /** Why a row is skipped, or a short note for "no change". */
  message: string;
  /** What will change, e.g. "Status: Confirmed → Shipped". */
  changes: string[];
  /** Things worth a second look. The row is still updated. */
  warnings: string[];
  /** Which email the customer gets, if any. */
  email: "shipped" | "delivered" | null;
}

interface PlannedUpdate {
  id: string;
  fromStatus: string;
  data: Prisma.OrderUpdateInput;
  email: "shipped" | "delivered" | null;
}

const RANK: Record<string, number> = { PENDING: 0, CONFIRMED: 0, PROCESSING: 1, SHIPPED: 2, DELIVERED: 3 };
const label = (s: string) => ORDER_STATUS_LABEL[s] ?? s;

/** Checks every row against the real orders. Changes nothing. */
export async function planBulkUpdate(rows: CsvRow[]): Promise<{ results: RowResult[]; updates: Map<number, PlannedUpdate> }> {
  const numbers = [...new Set(rows.map((r) => r.orderNumber).filter(Boolean))];
  const orders = await prisma.order.findMany({ where: { orderNumber: { in: numbers } } });
  const byNumber = new Map(orders.map((o) => [o.orderNumber, o]));

  const seen = new Map<string, number>();
  const results: RowResult[] = [];
  const updates = new Map<number, PlannedUpdate>();

  for (const r of rows) {
    const base: RowResult = { line: r.line, orderNumber: r.orderNumber, customer: "", outcome: "problem", message: "", changes: [], warnings: [], email: null };
    const problem = (message: string) => results.push({ ...base, message });

    if (!r.orderNumber) {
      problem("The order number is empty.");
      continue;
    }
    const firstLine = seen.get(r.orderNumber);
    if (firstLine !== undefined) {
      problem(`This order is already in the file on line ${firstLine}. Keep one row per order.`);
      continue;
    }
    seen.set(r.orderNumber, r.line);

    const order = byNumber.get(r.orderNumber);
    if (!order) {
      problem("No order has this number. Check it for typos.");
      continue;
    }
    base.customer = order.customerName;

    if (order.status === "CANCELLED") {
      problem("This order is cancelled, so it can't be changed.");
      continue;
    }
    if (order.status === "PENDING" && order.paymentMethod === "ONLINE") {
      problem("This order is still waiting for the online payment. It can be updated once it is paid.");
      continue;
    }

    const wanted = readStatus(r.status);
    if ("error" in wanted) {
      problem(wanted.error);
      continue;
    }
    if (looksLikeExcelDamage(r.trackingNumber)) {
      problem(`The tracking number reads ${r.trackingNumber}. A spreadsheet has shortened it and the real digits are lost. Format the Tracking number column as Text, type the number again and save as CSV.`);
      continue;
    }
    if (r.courier.length > 60) {
      problem("The courier name is too long (60 letters at most).");
      continue;
    }
    if (r.trackingNumber.length > 300) {
      problem("The tracking number is too long.");
      continue;
    }

    const changes: string[] = [];
    const warnings: string[] = [];
    const data: Prisma.OrderUpdateInput = {};
    const newStatus: BulkStatus | null = wanted.status && wanted.status !== order.status ? wanted.status : null;
    const newCourier = r.courier && r.courier !== (order.courier ?? "") ? r.courier : null;
    const newTracking = r.trackingNumber && r.trackingNumber !== (order.trackingNumber ?? "") ? r.trackingNumber : null;

    if (newStatus) {
      changes.push(`Status: ${label(order.status)} → ${label(newStatus)}`);
      data.status = newStatus;
      if (newStatus === "SHIPPED" && !order.shippedAt) data.shippedAt = new Date();
      if (newStatus === "DELIVERED") data.deliveredAt = new Date();
      if (RANK[newStatus] < RANK[order.status]) warnings.push(`This moves the order backwards, from ${label(order.status)} to ${label(newStatus)}.`);
      if (newStatus === "DELIVERED" && order.status !== "SHIPPED") warnings.push("This skips the Shipped step, so the customer gets no shipped email.");
    }
    if (newCourier) {
      changes.push(`Courier: ${order.courier ? `${order.courier} → ` : ""}${newCourier}`);
      data.courier = newCourier;
    }
    if (newTracking) {
      changes.push(`Tracking no.: ${order.trackingNumber ? `${order.trackingNumber} → ` : ""}${newTracking}`);
      data.trackingNumber = newTracking;
    }

    const finalStatus = newStatus ?? order.status;
    if (finalStatus === "SHIPPED" && (newStatus || newCourier || newTracking)) {
      if (!(newTracking ?? order.trackingNumber)) warnings.push("There is no tracking number, so the customer's email will not have one.");
      if (!(newCourier ?? order.courier)) warnings.push("There is no courier name.");
    }

    // The same rules as updating one order by hand: an email goes out when the status changes to Shipped or Delivered,
    // and again if an order that is already Shipped gets a new tracking number.
    let email: RowResult["email"] = null;
    if (newStatus === "SHIPPED") email = "shipped";
    else if (newStatus === "DELIVERED") email = "delivered";
    else if (!newStatus && order.status === "SHIPPED" && newTracking) email = "shipped";
    if (email && !order.customerEmail) {
      email = null;
      warnings.push("This customer has no email address, so nobody is emailed.");
    }

    if (changes.length === 0) {
      results.push({ ...base, outcome: "same", message: wanted.status || r.courier || r.trackingNumber ? "Already up to date." : "Nothing to change on this row.", warnings: [] });
      continue;
    }
    results.push({ ...base, outcome: "update", changes, warnings, email });
    updates.set(r.line, { id: order.id, fromStatus: order.status, data, email });
  }
  return { results, updates };
}

export interface ApplyReport {
  updated: number;
  failed: { line: number; orderNumber: string; message: string }[];
  emailsQueued: number;
}

/** Re-checks the file against the orders as they are right now, then updates every row that is fine and emails the customers. */
export async function applyBulkUpdate(rows: CsvRow[]): Promise<{ results: RowResult[]; report: ApplyReport }> {
  const { results, updates } = await planBulkUpdate(rows);
  const failed: ApplyReport["failed"] = [];
  const emails: { id: string; kind: "shipped" | "delivered" }[] = [];
  let updated = 0;

  for (const r of results) {
    const plan = updates.get(r.line);
    if (!plan) continue;
    try {
      // Only if the order is still in the state we checked: if someone changed it a moment ago, it is skipped, not overwritten.
      const { count } = await prisma.order.updateMany({ where: { id: plan.id, status: plan.fromStatus as never }, data: plan.data as Prisma.OrderUpdateManyMutationInput });
      if (count === 0) {
        failed.push({ line: r.line, orderNumber: r.orderNumber, message: "The order was changed by someone else a moment ago, so it was left alone. Upload the file again." });
        continue;
      }
      updated++;
      if (plan.email) emails.push({ id: plan.id, kind: plan.email });
    } catch (err) {
      console.error("[bulk-update] failed", r.orderNumber, err);
      failed.push({ line: r.line, orderNumber: r.orderNumber, message: "Could not be saved. Try this row again." });
    }
  }

  if (emails.length) {
    // One after another, so the mail server isn't hit with dozens of messages at once.
    inBackground(async () => {
      for (const { id, kind } of emails) {
        try {
          const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
          if (!order) continue;
          if (kind === "shipped") await sendOrderShipped(order);
          else await sendOrderDelivered(order);
        } catch (err) {
          console.error("[bulk-update] email failed", id, err);
        }
      }
    });
  }
  return { results, report: { updated, failed, emailsQueued: emails.length } };
}
