import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import type { TrendPoint } from '../types'
import { fmtTokens, fmtPeriod } from '../utils/format'
import ChartCard, { AXIS_TICK } from './ChartCard'

const ratio = (a: number, b: number) => (b > 0 ? a / b : null)

const METRICS = [
  { key: 'outPerUsd', title: 'Output tokens per $',       color: '#22c55e', fmt: (v: number) => fmtTokens(Math.round(v)) },
  { key: 'cachePct',  title: 'Cache-read share of spend', color: '#f59e0b', fmt: (v: number) => `${v.toFixed(1)}%` },
  { key: 'perReq',    title: '$ per request',             color: '#3b82f6', fmt: (v: number) => `$${v.toFixed(3)}` },
] as const

export default function EfficiencyCharts({ data }: { data: TrendPoint[] }) {
  const rows = data.map(p => {
    const cache = ratio(p.cache_read_cost_usd, p.cost_usd)
    return {
      period:    p.period,
      outPerUsd: ratio(p.output, p.cost_usd),
      cachePct:  cache == null ? null : cache * 100,
      perReq:    ratio(p.cost_usd, p.requests),
    }
  })

  return (
    <ChartCard
      title="Efficiency"
      subtitle="Output/$ is throughput, not effectiveness. A rising cache-read share means sessions are carrying more context."
      empty={rows.length === 0}
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {METRICS.map(m => (
          <div key={m.key}>
            <p className="text-xs text-gray-500 mb-2">{m.title}</p>
            <ResponsiveContainer width="100%" height={150}>
              <LineChart data={rows} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
                <XAxis dataKey="period" tick={AXIS_TICK} tickFormatter={fmtPeriod} axisLine={false} tickLine={false} />
                <YAxis tick={AXIS_TICK} tickFormatter={(v: number) => m.fmt(v)} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  cursor={false}
                  formatter={(v: number) => [m.fmt(v), m.title]}
                  contentStyle={{ backgroundColor: '#1f2937', border: '1px solid #374151', borderRadius: '8px' }}
                  labelStyle={{ color: '#e5e7eb' }}
                  itemStyle={{ color: '#9ca3af' }}
                />
                <Line dataKey={m.key} stroke={m.color} strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ))}
      </div>
    </ChartCard>
  )
}
