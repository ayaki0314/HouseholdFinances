"use client";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { colorFor, topWithOther, yen } from "@/lib/client/api";
import type { MonthSummary } from "@/lib/client/types";

/** 勘定科目の比重：ドーナツ＋凡例（名前・金額・割合） */
export function TitleDonut({ byTitle, emptyText }: { byTitle: Record<string, number>; emptyText: string }) {
  const data = topWithOther(byTitle);
  const order = data.map((d) => d.name);
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!data.length) return <p className="py-10 text-center text-sm text-muted">{emptyText}</p>;
  return (
    <div className="grid items-center gap-4 sm:grid-cols-2">
      <div className="relative h-56">
        <ResponsiveContainer>
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="92%"
              paddingAngle={1}
              stroke="#ffffff"
              strokeWidth={2}
              cornerRadius={4}
              isAnimationActive
            >
              {data.map((d) => (
                <Cell key={d.name} fill={colorFor(d.name, order)} />
              ))}
            </Pie>
            <Tooltip
              formatter={(v) => yen(Number(v))}
              contentStyle={{ borderRadius: 12, border: "none", boxShadow: "0 8px 24px rgba(0,0,0,.12)" }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xs text-muted">合計</span>
          <span className="text-lg font-bold">{yen(total)}</span>
        </div>
      </div>
      <ul className="space-y-1.5 text-sm">
        {data.map((d) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorFor(d.name, order) }} aria-hidden />
            <span className="flex-1 truncate">{d.name}</span>
            <span className="tabular-nums font-semibold">{yen(d.value)}</span>
            <span className="w-12 text-right text-xs tabular-nums text-muted">{total ? Math.round((d.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 月毎の収入と支出（2 系列） */
export function MonthlyBars({ summaries }: { summaries: MonthSummary[] }) {
  const data = summaries.map((s) => ({ month: `${s.month}月`, 収入: s.incomeTotal, 支出: s.expenseTotal }));
  return (
    <div>
      <div className="mb-2 flex gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#257de0]" aria-hidden />
          収入
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#f47230]" aria-hidden />
          支出
        </span>
      </div>
      <div className="h-56">
        <ResponsiveContainer>
          <BarChart data={data} barGap={2} margin={{ left: -12, right: 4 }}>
            <CartesianGrid vertical={false} stroke="#eef0f4" />
            <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} interval={0} />
            <YAxis
              tickLine={false}
              axisLine={false}
              fontSize={11}
              tickFormatter={(v) => (Math.abs(v) >= 10000 ? `${Math.round(v / 10000)}万` : String(v))}
            />
            <Tooltip
              cursor={{ fill: "rgba(79,70,229,0.06)" }}
              formatter={(v) => yen(Number(v))}
              contentStyle={{ borderRadius: 12, border: "none", boxShadow: "0 8px 24px rgba(0,0,0,.12)" }}
            />
            <Bar dataKey="収入" fill="#257de0" radius={[4, 4, 0, 0]} maxBarSize={14} />
            <Bar dataKey="支出" fill="#f47230" radius={[4, 4, 0, 0]} maxBarSize={14} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
