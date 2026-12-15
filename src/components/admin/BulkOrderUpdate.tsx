"use client";

import Link from "next/link";
import { useRef, useState } from "react";

interface Row {
  line: number;
  orderNumber: string;
  customer: string;
  outcome: "update" | "same" | "problem";
  message: string;
  changes: string[];
  warnings: string[];
  email: "shipped" | "delivered" | null;
}
interface Report {
  updated: number;
  failed: { line: number; orderNumber: string; message: string }[];
  emailsQueued: number;
}
type Filter = "all" | "update" | "problem" | "same";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function BulkOrderUpdate({ waiting }: { waiting: number }) {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState<"check" | "apply" | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [dragging, setDragging] = useState(false);
  const [pasted, setPasted] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const count = (o: Row["outcome"]) => rows?.filter((r) => r.outcome === o).length ?? 0;
  const toUpdate = count("update");
  const emails = rows?.filter((r) => r.outcome === "update" && r.email) ?? [];

  function reset() {
    setCsv("");
    setFileName("");
    setRows(null);
    setReport(null);
    setError("");
    setFilter("all");
    setPasted("");
    if (input.current) input.current.value = "";
  }

  async function send(text: string, apply: boolean) {
    setBusy(apply ? "apply" : "check");
    setError("");
    try {
      const res = await fetch("/api/admin/orders/bulk-csv", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csv: text, apply }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        if (!apply) setRows(null);
        return;
      }
      setRows(data.results);
      if (apply) setReport(data.report);
    } catch {
      setError("Could not reach the server. Check your internet and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function check(text: string, name: string) {
    setReport(null);
    setRows(null);
    setFilter("all");
    setCsv(text);
    setFileName(name);
    await send(text, false);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      setError("This is an Excel file. In Excel choose File → Save As → “CSV (Comma delimited)”, then upload that file.");
      return;
    }
    if (file.size > 400_000) {
      setError("This file is too big. Upload at most 300 orders at a time.");
      return;
    }
    await check(await file.text(), file.name);
  }

  function apply() {
    if (!rows || toUpdate === 0) return;
    const mail = emails.length ? `\n\n${plural(emails.length, "customer")} will be emailed.` : "";
    if (!confirm(`Update ${plural(toUpdate, "order")}?${mail}`)) return;
    void send(csv, true);
  }

  const shown = rows?.filter((r) => filter === "all" || r.outcome === filter) ?? [];

  return (
    <div className="space-y-6">
      {!report && (
        <>
          <section className="card p-6">
            <h2 className="font-serif text-lg font-semibold">1. Get the sheet</h2>
            <p className="mt-1 text-sm text-muted">Download a sheet, fill in the Status, Courier and Tracking number for each order, then save it as a CSV file.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <a href="/api/admin/orders/bulk-csv?orders=ready" className="btn btn-dark btn-sm" download>
                Download my {waiting > 0 ? `${waiting} ` : ""}orders waiting to ship
              </a>
              <a href="/api/admin/orders/bulk-csv" className="btn btn-line btn-sm" download>Download an empty sheet</a>
            </div>
            <ul className="mt-5 space-y-1.5 text-sm text-muted">
              <li><strong className="text-ink">Order number</strong>: for example CB-26-00123. Required.</li>
              <li><strong className="text-ink">Status</strong>: Confirmed, Packing, Shipped or Delivered. Leave it empty to keep the status as it is. Customers are emailed when an order becomes Shipped or Delivered.</li>
              <li><strong className="text-ink">Courier</strong> and <strong className="text-ink">Tracking number</strong>: leave empty to keep what is there now.</li>
              <li>You can also upload your own sheet. The column titles just need to be there, in any order. Extra columns are ignored.</li>
            </ul>
            <p className="mt-3 rounded-sm bg-amber-50 p-3 text-xs text-amber-900">Tip for Excel: long tracking numbers can turn into 1.2E+12. Before typing them, select the Tracking number column and set its format to Text. If that happens we will tell you, and nothing is changed for that order.</p>
          </section>

          <section className="card p-6">
            <h2 className="font-serif text-lg font-semibold">2. Upload it</h2>
            <p className="mt-1 text-sm text-muted">We check the sheet first and show you everything that would change. Nothing is saved until you press the update button in step 3.</p>
            <label
              htmlFor="bulk-file"
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); void onFile(e.dataTransfer.files[0]); }}
              className={`mt-4 flex cursor-pointer flex-col items-center justify-center gap-1 border-2 border-dashed p-8 text-center transition-colors ${dragging ? "border-ink bg-cream" : "border-line hover:border-ink"}`}
            >
              <span className="text-sm font-semibold">{busy === "check" ? "Checking the sheet…" : fileName ? `${fileName}: choose another file` : "Choose a CSV file, or drop it here"}</span>
              <span className="text-xs text-muted">Up to 300 orders at a time</span>
              <input ref={input} id="bulk-file" type="file" accept=".csv,.txt,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-muted underline">Or paste rows copied from a spreadsheet</summary>
              <textarea className="input mt-3 min-h-32 font-mono text-xs" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={"Order number\tStatus\tCourier\tTracking number\nCB-26-00123\tShipped\tDelhivery\t1234567890"} aria-label="Pasted rows" />
              <button className="btn btn-line btn-sm mt-2" disabled={!pasted.trim() || busy !== null} onClick={() => void check(pasted, "pasted rows")}>Check pasted rows</button>
            </details>
            {error && <p role="alert" className="mt-4 bg-blush p-3 text-sm font-medium text-berry">{error}</p>}
          </section>
        </>
      )}

      {rows && !report && (
        <section className="card p-6">
          <h2 className="font-serif text-lg font-semibold">3. Check and update</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Box tone="good" n={toUpdate} label={toUpdate === 1 ? "order will be updated" : "orders will be updated"} />
            <Box tone="plain" n={count("same")} label="already up to date" />
            <Box tone={count("problem") ? "bad" : "plain"} n={count("problem")} label={count("problem") === 1 ? "row has a problem and is skipped" : "rows have problems and are skipped"} />
          </div>
          {emails.length > 0 && (
            <p className="mt-4 rounded-sm bg-sky-50 p-3 text-sm text-sky-900">
              {plural(emails.length, "customer")} will be emailed: {emails.filter((r) => r.email === "shipped").length} “shipped”{emails.some((r) => r.email === "delivered") ? `, ${emails.filter((r) => r.email === "delivered").length} “delivered”` : ""}.
            </p>
          )}

          <div className="no-scrollbar mt-5 flex gap-2 overflow-x-auto">
            {(
              [
                ["all", `All (${rows.length})`],
                ["update", `Will update (${toUpdate})`],
                ["problem", `Problems (${count("problem")})`],
                ["same", `No change (${count("same")})`],
              ] as [Filter, string][]
            ).map(([k, l]) => (
              <button key={k} type="button" className="chip" data-active={filter === k} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>

          <div className="mt-4 overflow-x-auto border border-line">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                  <th className="px-4 py-3 font-semibold">Line</th>
                  <th className="px-4 py-3 font-semibold">Order</th>
                  <th className="px-4 py-3 font-semibold">What happens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((r) => (
                  <tr key={r.line} className={r.outcome === "problem" ? "bg-blush/50" : undefined}>
                    <td className="px-4 py-3 align-top text-muted">{r.line}</td>
                    <td className="px-4 py-3 align-top">
                      <span className="whitespace-nowrap font-semibold">{r.orderNumber || "(empty)"}</span>
                      {r.customer && <span className="block text-xs text-muted">{r.customer}</span>}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {r.outcome === "update" && (
                        <>
                          <ul className="space-y-0.5">{r.changes.map((c) => <li key={c}>{c}</li>)}</ul>
                          {r.email && <p className="mt-1 text-xs font-medium text-sky-800">Customer is emailed ({r.email}).</p>}
                          {r.warnings.map((w) => <p key={w} className="mt-1 text-xs font-medium text-amber-800">Check: {w}</p>)}
                        </>
                      )}
                      {r.outcome === "same" && <span className="text-muted">{r.message}</span>}
                      {r.outcome === "problem" && <span className="font-medium text-berry">Skipped: {r.message}</span>}
                    </td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={3} className="px-4 py-8 text-center text-muted">Nothing in this list.</td></tr>}
              </tbody>
            </table>
          </div>

          {error && <p role="alert" className="mt-4 bg-blush p-3 text-sm font-medium text-berry">{error}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button className="btn btn-dark" disabled={busy !== null || toUpdate === 0} onClick={apply}>
              {busy === "apply" ? "Updating…" : toUpdate === 0 ? "Nothing to update" : `Update ${plural(toUpdate, "order")}${emails.length ? ` and email ${plural(emails.length, "customer")}` : ""}`}
            </button>
            <button className="btn btn-line" disabled={busy !== null} onClick={reset}>Start again</button>
            {count("problem") > 0 && toUpdate > 0 && <span className="text-xs text-muted">Rows with problems are left out. Fix them in your sheet and upload it again afterwards.</span>}
          </div>
        </section>
      )}

      {report && (
        <section className="card space-y-4 p-6" role="status">
          <h2 className="font-serif text-lg font-semibold text-emerald-800">Done: {plural(report.updated, "order")} updated</h2>
          {report.emailsQueued > 0 && <p className="text-sm">{plural(report.emailsQueued, "customer")} {report.emailsQueued === 1 ? "is" : "are"} being emailed now. This takes a minute or two.</p>}
          {report.failed.length > 0 && (
            <div className="bg-blush p-4 text-sm">
              <p className="font-semibold text-berry">{plural(report.failed.length, "order")} could not be updated:</p>
              <ul className="mt-2 space-y-1">{report.failed.map((f) => <li key={f.line}><strong>{f.orderNumber}</strong> (line {f.line}): {f.message}</li>)}</ul>
            </div>
          )}
          {rows && count("problem") > 0 && <p className="text-sm text-muted">{plural(count("problem"), "row")} {count("problem") === 1 ? "was" : "were"} skipped because of problems. Fix {count("problem") === 1 ? "it" : "them"} in your sheet and upload it again.</p>}
          <div className="flex flex-wrap gap-3">
            <Link href="/admin/orders" className="btn btn-dark btn-sm">Back to orders</Link>
            <button className="btn btn-line btn-sm" onClick={reset}>Upload another file</button>
          </div>
        </section>
      )}
    </div>
  );
}

function Box({ n, label, tone }: { n: number; label: string; tone: "good" | "bad" | "plain" }) {
  const style = tone === "good" ? "border-emerald-300 bg-emerald-50 text-emerald-900" : tone === "bad" ? "border-red-300 bg-red-50 text-red-800" : "border-line bg-white text-ink";
  return (
    <div className={`border p-4 ${style}`}>
      <p className="font-serif text-3xl font-semibold">{n}</p>
      <p className="text-sm">{label}</p>
    </div>
  );
}
