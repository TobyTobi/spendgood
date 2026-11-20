import * as React from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { formatMoney } from '@/lib/money';
import type { SeriesPoint } from '@/lib/finance';

export const CHART = {
  income: 'hsl(var(--positive))',
  expenses: '#f0616d',
  net: 'hsl(var(--foreground))',
  grid: 'hsl(var(--border))',
  axis: 'hsl(var(--muted-foreground))',
  budget: 'hsl(var(--muted-foreground))',
};

function TooltipBox({ title, rows }: { title?: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg">
      {title && <p className="mb-1 font-semibold">{title}</p>}
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {r.color && <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />}{r.label}
          </span>
          <span className="tabular font-medium">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

export function CashFlowChart({ data, currency, height = 280, showNet = true }: { data: SeriesPoint[]; currency: string; height?: number; showNet?: boolean }) {
  const rows = data.map((d) => ({ ...d, incomeV: d.income / 100, expensesV: d.expenses / 100, netV: d.net / 100 }));
  return (
    <div style={{ height }} role="img" aria-label={`Income versus expenses chart, ${data.length} periods`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} />
          <YAxis tickLine={false} axisLine={false} width={80} tickMargin={4} tick={{ fill: CHART.axis, fontSize: 11 }}
            tickFormatter={(v: number) => formatMoney(Math.round(v * 100), currency, { compact: true })} />
          <Tooltip
            cursor={{ fill: 'hsl(var(--secondary))', opacity: 0.6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as SeriesPoint;
              return <TooltipBox title={p.label} rows={[
                { label: 'Income', value: formatMoney(p.income, currency), color: CHART.income },
                { label: 'Expenses', value: formatMoney(p.expenses, currency), color: CHART.expenses },
                { label: 'Net cash flow', value: formatMoney(p.net, currency, { signed: true }), color: CHART.net },
              ]} />;
            }}
          />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          <Bar dataKey="incomeV" name="Income" fill={CHART.income} radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Bar dataKey="expensesV" name="Expenses" fill={CHART.expenses} radius={[4, 4, 0, 0]} maxBarSize={28} />
          {showNet && <Line dataKey="netV" name="Net cash flow" type="linear" stroke={CHART.net} strokeWidth={2} dot={{ r: 3, fill: 'hsl(var(--card))', strokeWidth: 2 }} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface DonutDatum { id: string; name: string; value: number; color: string }

export function DonutChart({ data, currency, activeId, onSelect, centerLabel, height = 240 }: {
  data: DonutDatum[]; currency: string; activeId?: string | null; onSelect?: (id: string | null) => void; centerLabel?: string; height?: number;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="relative" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data.map((d) => ({ ...d, v: d.value / 100 }))}
            dataKey="v"
            nameKey="name"
            innerRadius="62%"
            outerRadius="92%"
            paddingAngle={1.5}
            stroke="none"
            onClick={(d: { id?: string; payload?: { id: string } }) => {
              const id = d.payload?.id ?? d.id ?? null;
              onSelect?.(id === activeId ? null : id);
            }}
            className={onSelect ? 'cursor-pointer' : undefined}
            isAnimationActive={false}
          >
            {data.map((d) => (
              <Cell key={d.id} fill={d.color} opacity={activeId && activeId !== d.id ? 0.3 : 1} />
            ))}
          </Pie>
          <Tooltip content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as DonutDatum;
            return <TooltipBox title={p.name} rows={[{ label: 'Amount', value: formatMoney(p.value, currency) }, { label: 'Share', value: `${total ? ((p.value / total) * 100).toFixed(1) : 0}%` }]} />;
          }} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xs text-muted-foreground">{centerLabel ?? 'Total'}</span>
        <span className="tabular text-lg font-semibold">{formatMoney(total, currency, { compact: total >= 1000000 })}</span>
      </div>
    </div>
  );
}

export function Sparkline({ values, color = CHART.income }: { values: number[]; color?: string }) {
  const id = React.useId().replace(/:/g, '');
  if (values.length < 2) return null;
  return (
    <div className="h-8 w-20" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={values.map((v, i) => ({ i, v }))} margin={{ top: 2, bottom: 2, left: 0, right: 0 }}>
          <defs>
            <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.25} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.5} fill={`url(#g${id})`} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HBarChart({ data, currency, height, compareLabel = 'Budget' }: { data: { name: string; value: number; color?: string; budget?: number }[]; currency: string; height?: number; compareLabel?: string }) {
  const h = height ?? Math.max(160, data.length * 34 + 30);
  return (
    <div style={{ height: h }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data.map((d) => ({ ...d, v: d.value / 100, b: d.budget !== undefined ? d.budget / 100 : undefined }))} layout="vertical" margin={{ left: 4, right: 16, top: 4, bottom: 4 }}>
          <CartesianGrid horizontal={false} stroke={CHART.grid} strokeDasharray="3 3" />
          <XAxis type="number" tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} tickFormatter={(v: number) => formatMoney(Math.round(v * 100), currency, { compact: true })} />
          <YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 12 }} />
          <Tooltip cursor={{ fill: 'hsl(var(--secondary))', opacity: 0.6 }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as { name: string; value: number; budget?: number };
            const rows = [{ label: 'Actual', value: formatMoney(p.value, currency) }];
            if (p.budget !== undefined) rows.push({ label: compareLabel, value: formatMoney(p.budget, currency) });
            return <TooltipBox title={p.name} rows={rows} />;
          }} />
          {data.some((d) => d.budget !== undefined) && <Bar dataKey="b" name={compareLabel} fill={CHART.budget} opacity={0.25} radius={[0, 4, 4, 0]} barSize={14} />}
          <Bar dataKey="v" name="Actual" radius={[0, 4, 4, 0]} barSize={14}>
            {data.map((d, i) => <Cell key={i} fill={d.color ?? CHART.income} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrendLineChart({ data, currency, lines, height = 260 }: {
  data: Record<string, number | string>[]; currency: string; lines: { key: string; name: string; color: string }[]; height?: number;
}) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} />
          <YAxis tickLine={false} axisLine={false} width={56} tick={{ fill: CHART.axis, fontSize: 11 }} tickFormatter={(v: number) => formatMoney(Math.round(v * 100), currency, { compact: true })} />
          <Tooltip content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            return <TooltipBox title={String(label)} rows={payload.map((p) => ({ label: String(p.name), value: formatMoney(Math.round(Number(p.value) * 100), currency), color: String(p.color) }))} />;
          }} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
          {lines.map((l) => (
            <Area key={l.key} type="monotone" dataKey={l.key} name={l.name} stroke={l.color} fill={l.color} fillOpacity={0.08} strokeWidth={2} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
