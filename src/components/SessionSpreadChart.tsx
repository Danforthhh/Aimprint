import { ComposedChart, Area, Line, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import type { TrendPoint } from '../types'
import { fmtCost, fmtPeriod } from '../utils/format'
import ChartCard, { TipBox, AXIS_TICK } from './ChartCard'

interface Props {
  data: TrendPoint[]
  kind: 'time' | 'cost'
}

function fmtHM(minutes: number): string {
  const t = Math.round(minutes)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

const CFG = {
  time: {
    title: 'Active time per session',
    subtitle: 'Band = shortest to longest session, line = average (idle gaps > 15 min skipped, sessions < 5 min excluded)',
    maxLabel: 'Longest',
    color: '#3b82f6',
    value: (p: TrendPoint) => p.active_s?.map(s => s / 60),   // seconds → minutes
    fmt: fmtHM,
    tick: (v: number) => `${Math.round(v)}m`,
  },
  cost: {
    title: 'Cost per session',
    subtitle: 'Band = cheapest to top session, line = average — the top-session line is the "biggest session" trend',
    maxLabel: 'Top session',
    color: '#22c55e',
    value: (p: TrendPoint) => p.session_cost ?? undefined,
    fmt: fmtCost,
    tick: (v: number) => `$${v}`,
  },
}

export default function SessionSpreadChart({ data, kind }: Props) {
  const c = CFG[kind]
  // Range area: [min, max] per period; null → gap
  const rows = data.map(p => {
    const v = c.value(p)
    return {
      period: p.period, sessions: p.sessions, brief: p.brief,
      range: v ? [v[0], v[2]] : null,
      avg: v ? v[1] : null,
      max: v ? v[2] : null,
      min: v ? v[0] : null,
    }
  })
  const empty = rows.every(r => r.range === null)

  return (
    <ChartCard title={c.title} subtitle={c.subtitle} empty={empty}>
      <ResponsiveContainer width="100%" height={200}>
        <ComposedChart data={rows} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
          <XAxis dataKey="period" tick={AXIS_TICK} tickFormatter={fmtPeriod} axisLine={false} tickLine={false} />
          <YAxis tick={AXIS_TICK} tickFormatter={c.tick} axisLine={false} tickLine={false} width={44} />
          <Tooltip
            cursor={false}
            content={({ active, payload, label }) => {
              const r = active ? payload?.[0]?.payload as (typeof rows)[number] | undefined : undefined
              if (!r) return null
              const tip: [string, string][] = [['Sessions', `${r.sessions}${r.brief ? ` (+${r.brief} brief)` : ''}`]]
              if (r.min != null && r.avg != null && r.max != null) {
                tip.push(['Min', c.fmt(r.min)], ['Average', c.fmt(r.avg)], [c.maxLabel, c.fmt(r.max)])
              }
              return <TipBox label={String(label)} rows={tip} />
            }}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: '#9ca3af' }} />
          <Area dataKey="range" name="Min–max" stroke="none" fill={c.color} fillOpacity={0.2} isAnimationActive={false} />
          <Line dataKey="max" name={c.maxLabel} stroke={c.color} strokeOpacity={0.6} strokeDasharray="4 3" dot={false} />
          <Line dataKey="avg" name="Average" stroke={c.color} strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}
