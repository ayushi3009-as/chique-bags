"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export default function SalesChart({ data }: { data: { day: string; full?: string; sales: number; orders: number }[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e6dccb" />
          <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={12} interval="preserveStartEnd" minTickGap={14} />
          <YAxis tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v: number) => (v >= 1000 ? `${v / 1000}k` : String(v))} />
          <Tooltip
            cursor={{ fill: "#f6efe3" }}
            labelFormatter={(label, payload) => payload?.[0]?.payload?.full ?? label}
            formatter={(value, name, item) => (name === "sales" ? [`₹${Number(value).toLocaleString("en-IN")} · ${item.payload.orders} order${item.payload.orders === 1 ? "" : "s"}`, "Sales"] : [value, "Orders"])}
            contentStyle={{ borderRadius: 12, border: "1px solid #e6dccb", fontSize: 13 }}
          />
          <Bar dataKey="sales" fill="#b08d57" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
