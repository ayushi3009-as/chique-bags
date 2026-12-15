/** The dates shown on the admin dashboard graph, and how the orders are grouped into bars. All dates are Indian time. */

export type RangeKind = "7" | "30" | "month" | "custom";

export interface DashboardRange {
  kind: RangeKind;
  /** First and last day shown, as YYYY-MM-DD (both days included). */
  from: string;
  to: string;
  start: Date;
  /** The moment after the last day ends. */
  end: Date;
  title: string;
  /** Set when the chosen dates could not be used; the default 7 days is shown instead. */
  problem: string | null;
}

export interface ChartPoint {
  /** The short label under the bar. */
  day: string;
  /** The full label in the tooltip. */
  full: string;
  sales: number;
  orders: number;
}

const DAY = 24 * 60 * 60 * 1000;
export const MAX_DAYS = 366;

const ist = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const startOfDay = (key: string) => new Date(`${key}T00:00:00+05:30`);
const isDay = (v?: string): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(startOfDay(v).getTime()));
const addDays = (key: string, n: number) => ist(new Date(startOfDay(key).getTime() + n * DAY));
const show = (key: string, opts: Intl.DateTimeFormatOptions) => startOfDay(key).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", ...opts });

export function resolveRange(sp: { range?: string; from?: string; to?: string }, now = new Date()): DashboardRange {
  const today = ist(now);
  const make = (kind: RangeKind, from: string, to: string, title: string, problem: string | null = null): DashboardRange => ({
    kind,
    from,
    to,
    start: startOfDay(from),
    end: startOfDay(addDays(to, 1)),
    title,
    problem,
  });
  const last7 = (problem: string | null = null) => make("7", addDays(today, -6), today, "Last 7 days", problem);

  if (sp.range === "30") return make("30", addDays(today, -29), today, "Last 30 days");
  if (sp.range === "month") return make("month", `${today.slice(0, 7)}-01`, today, "This month");

  if (sp.range === "custom" || sp.from || sp.to) {
    if (!isDay(sp.from) || !isDay(sp.to)) return last7("Choose both a from and a to date.");
    if (sp.to < sp.from) return last7("The “to” date is before the “from” date.");
    const to = sp.to > today ? today : sp.to; // nothing has happened in the future
    if (sp.from > today) return last7("The “from” date is in the future.");
    const days = (startOfDay(addDays(to, 1)).getTime() - startOfDay(sp.from).getTime()) / DAY;
    if (days > MAX_DAYS) return last7(`Choose at most ${MAX_DAYS} days at a time.`);
    const title = sp.from === to ? show(sp.from, { day: "numeric", month: "short", year: "numeric" }) : `${show(sp.from, { day: "numeric", month: "short" })} to ${show(to, { day: "numeric", month: "short", year: "numeric" })}`;
    return make("custom", sp.from, to, title);
  }
  return last7();
}

/**
 * Groups the orders into bars: one bar per day for up to 31 days, one per week up to about 4 months, and one per month beyond that,
 * so the graph stays readable. Days with no orders still get a bar.
 */
export function buildSeries(range: DashboardRange, orders: { total: number; createdAt: Date }[]): ChartPoint[] {
  const days = Math.round((range.end.getTime() - range.start.getTime()) / DAY);
  const dayKeys = Array.from({ length: days }, (_, i) => addDays(range.from, i));

  const bucketOf = (key: string, i: number): { id: string; day: string; full: string } => {
    if (days <= 31) {
      return { id: key, day: days <= 7 ? show(key, { weekday: "short" }) : show(key, { day: "numeric", month: "short" }), full: show(key, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) };
    }
    if (days <= 120) {
      const first = addDays(range.from, Math.floor(i / 7) * 7);
      const last = addDays(first, 6) > range.to ? range.to : addDays(first, 6);
      return { id: first, day: show(first, { day: "numeric", month: "short" }), full: `${show(first, { day: "numeric", month: "short" })} to ${show(last, { day: "numeric", month: "short", year: "numeric" })}` };
    }
    const month = key.slice(0, 7);
    return { id: month, day: show(`${month}-01`, { month: "short", year: "2-digit" }), full: show(`${month}-01`, { month: "long", year: "numeric" }) };
  };

  const points = new Map<string, ChartPoint>();
  const indexOfBucket = new Map<string, string>(); // day key -> bucket id
  dayKeys.forEach((key, i) => {
    const b = bucketOf(key, i);
    indexOfBucket.set(key, b.id);
    if (!points.has(b.id)) points.set(b.id, { day: b.day, full: b.full, sales: 0, orders: 0 });
  });
  for (const o of orders) {
    const p = points.get(indexOfBucket.get(ist(o.createdAt)) ?? "");
    if (p) {
      p.sales += o.total;
      p.orders += 1;
    }
  }
  return [...points.values()];
}
