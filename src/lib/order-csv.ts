/** Reading the spreadsheet (CSV) an admin uploads to update many orders at once. Pure functions: no database here. */

export type BulkStatus = "CONFIRMED" | "PROCESSING" | "SHIPPED" | "DELIVERED";

export interface CsvRow {
  /** The line number in the file (the header is line 1), so a problem can be pointed to exactly. */
  line: number;
  orderNumber: string;
  /** Empty when the cell was left blank. */
  status: string;
  courier: string;
  trackingNumber: string;
}

export type CsvReadResult = { ok: true; rows: CsvRow[]; delimiter: string } | { ok: false; error: string };

export const MAX_ROWS = 300;

/** Splits CSV text into rows of cells. Handles quotes, line breaks inside quotes, a leading byte-order mark, and , ; or tab separators. */
export function parseCsv(input: string): { rows: string[][]; delimiter: string } {
  const text = input.replace(/^﻿/, "");
  // Spreadsheets in some regions save with ; and a paste from Google Sheets is separated by tabs: pick the one the first line uses most.
  const firstLine = text.split(/\r\n|\n|\r/, 1)[0] ?? "";
  let delimiter = ",";
  let best = -1;
  for (const d of [",", ";", "\t"]) {
    const n = firstLine.split(d).length - 1;
    if (n > best) {
      best = n;
      delimiter = d;
    }
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return { rows, delimiter };
}

const norm = (s: string) => s.toLowerCase().replace(/[_\-.#:]+/g, " ").replace(/\s+/g, " ").trim();

const HEADERS = {
  orderNumber: ["order number", "order no", "order id", "order", "order num", "ordernumber", "order ref"],
  status: ["status", "order status"],
  courier: ["courier", "courier name", "courier partner", "carrier", "shipping partner", "shipped via"],
  trackingNumber: ["tracking number", "tracking no", "tracking", "tracking id", "tracking code", "awb", "awb number", "awb no", "waybill", "waybill number", "trackingnumber"],
} as const;

const STATUS_WORDS: Record<string, BulkStatus | "CANCELLED"> = {
  confirmed: "CONFIRMED",
  confirm: "CONFIRMED",
  packing: "PROCESSING",
  packed: "PROCESSING",
  processing: "PROCESSING",
  "being packed": "PROCESSING",
  shipped: "SHIPPED",
  shipping: "SHIPPED",
  dispatched: "SHIPPED",
  delivered: "DELIVERED",
  cancelled: "CANCELLED",
  canceled: "CANCELLED",
};

/** Turns what was typed in the Status column into a status, or says why it can't. Blank means "leave the status as it is". */
export function readStatus(raw: string): { status: BulkStatus | null } | { error: string } {
  const key = norm(raw);
  if (!key) return { status: null };
  const s = STATUS_WORDS[key];
  if (!s) return { error: `“${raw.trim()}” is not a status. Use Confirmed, Packing, Shipped or Delivered.` };
  if (s === "CANCELLED") return { error: "Cancel orders one at a time from the order page, because a cancel refunds the payment and returns the stock." };
  return { status: s };
}

/** Accepts CB-26-00003 in any case, and forgives a missing zero padding (cb-26-3) or a leading #. */
export function cleanOrderNumber(raw: string): string {
  const v = raw.trim().replace(/^#/, "").replace(/\s+/g, "").toUpperCase();
  const m = /^CB[-/]?(\d{2})[-/]?(\d{1,6})$/.exec(v);
  return m ? `CB-${m[1]}-${m[2].padStart(5, "0")}` : v;
}

/** A spreadsheet turns a long tracking number into 1.23457E+11 and loses digits for good. */
export function looksLikeExcelDamage(v: string): boolean {
  return /^\d+(\.\d+)?e\+?\d+$/i.test(v.trim());
}

/** Cleans a courier / tracking cell: spreadsheet quirks like ="123" or a leading apostrophe are removed. */
export function cleanCell(raw: string): string {
  let v = raw.trim();
  const wrapped = /^="(.*)"$/.exec(v);
  if (wrapped) v = wrapped[1];
  return v.replace(/^'/, "").trim();
}

export function readOrderCsv(text: string): CsvReadResult {
  const { rows, delimiter } = parseCsv(text);
  const nonEmpty = rows.map((cells, i) => ({ cells, line: i + 1 })).filter((r) => r.cells.some((c) => c.trim() !== ""));
  if (nonEmpty.length === 0) return { ok: false, error: "The file is empty. Download the sheet, fill it in and upload it again." };

  const header = nonEmpty[0].cells.map(norm);
  const find = (names: readonly string[]) => header.findIndex((h) => names.includes(h));
  const col = {
    orderNumber: find(HEADERS.orderNumber),
    status: find(HEADERS.status),
    courier: find(HEADERS.courier),
    trackingNumber: find(HEADERS.trackingNumber),
  };
  if (col.orderNumber < 0) {
    const seen = nonEmpty[0].cells.map((c) => c.trim()).filter(Boolean).join(", ");
    return { ok: false, error: `The first row must have the column titles, and one of them must be “Order number”. This file's first row says: ${seen || "(nothing)"}. Download the sheet to get the right titles.` };
  }
  if (col.status < 0 && col.courier < 0 && col.trackingNumber < 0) {
    return { ok: false, error: "There is nothing to update. Add at least one of these columns: Status, Courier, Tracking number." };
  }

  const body = nonEmpty.slice(1);
  if (body.length === 0) return { ok: false, error: "There are column titles but no orders below them. Add one order per row." };
  if (body.length > MAX_ROWS) return { ok: false, error: `This file has ${body.length} orders. Please upload at most ${MAX_ROWS} at a time.` };

  const at = (cells: string[], i: number) => (i >= 0 ? (cells[i] ?? "") : "");
  return {
    ok: true,
    delimiter,
    rows: body.map(({ cells, line }) => ({
      line,
      orderNumber: cleanOrderNumber(at(cells, col.orderNumber)),
      status: at(cells, col.status).trim(),
      courier: cleanCell(at(cells, col.courier)),
      trackingNumber: cleanCell(at(cells, col.trackingNumber)),
    })),
  };
}

/** Writes a value for a CSV cell, quoting it when needed. */
export function csvCell(v: string): string {
  return /[",\r\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}
