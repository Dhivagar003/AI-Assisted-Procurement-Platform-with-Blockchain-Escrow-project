/** Recharts components. Loaded lazily through ./charts so the chart library stays out of the first download. */
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts';
import { CHART_COLORS } from './chart-colors';

const tooltipStyle = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--popover-foreground)', fontSize: 12 };
const axis = { stroke: 'var(--muted-foreground)', fontSize: 11, tickLine: false, axisLine: false } as const;

/** Simple themed bar chart. `bars` maps data keys to labels. */
export default function BarsImpl({ data, bars, height = 220, money = false }: { data: Record<string, string | number>[]; bars: { key: string; label: string }[]; height?: number; money?: boolean }) {
  const fmt = (v: number) => money ? `₹${v >= 1000 ? `${Math.round(v / 100) / 10}k` : v}` : String(v);
  return <ResponsiveContainer width="100%" height={height}>
    <BarChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <XAxis dataKey="name" {...axis} />
      <YAxis {...axis} tickFormatter={fmt} allowDecimals={false} />
      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--muted)' }} formatter={(v: number) => money ? `₹${v.toLocaleString('en-IN')}` : v} />
      {bars.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
      {bars.map((b, i) => <Bar key={b.key} dataKey={b.key} name={b.label} fill={CHART_COLORS[i % 5]} radius={[6, 6, 0, 0]} maxBarSize={36} />)}
    </BarChart>
  </ResponsiveContainer>;
}

export function DonutImpl({ data, height = 220 }: { data: { name: string; value: number }[]; height?: number }) {
  const shown = data.filter(d => d.value > 0);
  if (!shown.length) return <p className="py-16 text-center text-sm text-muted-foreground">Nothing to show yet.</p>;
  return <ResponsiveContainer width="100%" height={height}>
    <PieChart>
      <Pie data={shown} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" paddingAngle={2} stroke="var(--card)">
        {shown.map((d, i) => <Cell key={d.name} fill={CHART_COLORS[i % 5]} />)}
      </Pie>
      <Tooltip contentStyle={tooltipStyle} />
      <Legend wrapperStyle={{ fontSize: 12 }} />
    </PieChart>
  </ResponsiveContainer>;
}

