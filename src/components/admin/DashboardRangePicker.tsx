import Link from "next/link";
import type { DashboardRange, RangeKind } from "@/lib/dashboard-range";

const PRESETS: { kind: Exclude<RangeKind, "custom">; label: string }[] = [
  { kind: "7", label: "7 days" },
  { kind: "30", label: "30 days" },
  { kind: "month", label: "This month" },
];

/** Chooses the dates of the dashboard graph: a quick pick, or any dates from one day to another. Plain links and a plain form, no script needed. */
export default function DashboardRangePicker({ range, today }: { range: DashboardRange; today: string }) {
  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        {PRESETS.map((p) => (
          <Link key={p.kind} href={p.kind === "7" ? "/admin" : `/admin?range=${p.kind}`} prefetch={false} className={`btn btn-sm ${range.kind === p.kind ? "btn-dark" : "btn-line"}`} aria-current={range.kind === p.kind ? "true" : undefined}>
            {p.label}
          </Link>
        ))}
        <form action="/admin" className="flex flex-wrap items-end gap-2 border-l border-line pl-3">
          <input type="hidden" name="range" value="custom" />
          <div><label className="label" htmlFor="dash-from">From</label><input id="dash-from" name="from" type="date" required defaultValue={range.from} max={today} className="input !w-auto" /></div>
          <div><label className="label" htmlFor="dash-to">To (including this day)</label><input id="dash-to" name="to" type="date" required defaultValue={range.to} max={today} className="input !w-auto" /></div>
          <button className={`btn btn-sm ${range.kind === "custom" ? "btn-dark" : "btn-line"}`}>Show</button>
        </form>
      </div>
      {range.problem && <p role="alert" className="bg-blush p-3 text-sm font-medium text-berry">{range.problem} Showing the last 7 days instead.</p>}
    </div>
  );
}
