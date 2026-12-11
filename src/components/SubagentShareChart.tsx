import { ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import type { TrendPoint } from '../types'
import { fmtCost, fmtPeriod } from '../utils/format'
import ChartCard, { TipBox, AXIS_TICK } from './ChartCard'

export default function SubagentShareChart({ data }: { data: TrendPoint[] }) {
  const rows = data.map(p => ({
    period: p.period,
    spawns: p.spawns,
    sub_cost: p.sub_cost_usd,
    pct: p.cost_usd > 0 ? (p.sub_cost_usd / p.cost_usd) * 100 : null,
  }))

  return (
    <ChartCard
      title="Subagent share"
      subtitle="How much work moved to subagents — spawns per period and their share of cost"
      empty={rows.length === 0}
    >
      <ResponsiveContainer width="100%" height={220}>
        <ComposedChart data={rows} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
          <XAxis dataKey="period" tick={AXIS_TICK} tickFormatter={fmtPeriod} axisLine={false} tickLine={false} />
          <YAxis yAxisId="left" allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} width={32} />
          <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tickFormatter={v => `${v}%`}
            tick={AXIS_TICK} axisLine={false} tickLine={false} width={40} />
          <Tooltip
            cursor={false}
            content={({ active, payload, label }) => {
              const r = active ? payload?.[0]?.payload as (typeof rows)[number] | undefined : undefined
              return r ? (
                <TipBox label={String(label)} rows={[
                  ['Spawns', String(r.spawns)],
                  ['Sub-$', fmtCost(r.sub_cost)],
                  ['Sub-%', r.pct == null ? '—' : `${r.pct.toFixed(1)}%`],
                ]} />
              ) : null
            }}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: '#9ca3af' }} />
          <Bar yAxisId="left" dataKey="spawns" name="Spawns" fill="#a855f7" radius={[2, 2, 0, 0]} />
          <Line yAxisId="right" dataKey="pct" name="Share of cost (%)" stroke="#f59e0b" strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}
