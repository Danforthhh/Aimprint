import { useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import type { ContextData } from '../types'
import { fmtTokens, fmtPeriod } from '../utils/format'
import { connectorName } from '../utils/connectors'
import ChartCard, { TipBox, AXIS_TICK } from './ChartCard'

type Tab = 'skills' | 'mcp' | 'tools'
const TABS: [Tab, string][] = [['skills', 'Skills'], ['mcp', 'MCP'], ['tools', 'Built-in tools']]
const COLOR = { skill: '168,85,247', mcp: '20,184,166', tool: '59,130,246' }   // purple / teal / blue
const TH = 'text-left text-xs text-gray-500 uppercase tracking-wider pb-2 pr-4 whitespace-nowrap'
const TD = 'py-1.5 pr-4 text-xs text-gray-400 whitespace-nowrap'

interface BarRow { label: string; tokens: number; tip: string }

function TokenBars({ rows, color }: { rows: BarRow[]; color: string }) {
  if (rows.length === 0) return <p className="text-sm text-gray-600 text-center py-6">Nothing recorded in this period</p>
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, rows.length * 26)}>
      <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 10, top: 0, bottom: 0 }}>
        <XAxis type="number" tickFormatter={n => fmtTokens(n)} tick={AXIS_TICK} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="label" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false} width={170} />
        <Tooltip
          cursor={false}
          content={({ active, payload }) => {
            const r = active ? payload?.[0]?.payload as BarRow | undefined : undefined
            return r ? <TipBox label={r.label} rows={[['~Tokens', fmtTokens(r.tokens, true)], ['Uses', r.tip]]} /> : null
          }}
        />
        <Bar dataKey="tokens" fill={`rgb(${color})`} radius={[0, 3, 3, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export default function ContextCard({ data }: { data: ContextData | null }) {
  const [tab, setTab] = useState<Tab>('skills')
  const d = data ?? { skills: [], mcp_servers: [], mcp_tools: [], tools: [], heatmap: [], largest: [] }

  const toolsByServer = new Map<string, string[]>()
  for (const t of d.mcp_tools) toolsByServer.set(t.server, [...(toolsByServer.get(t.server) ?? []), t.tool])
  const serverName = (s: string) => connectorName(s, toolsByServer.get(s) ?? [])

  // Heatmap: top 10 MCP servers + top 5 skills, one column per period, opacity ∝ log(tokens)
  const hmRows = [
    ...d.mcp_servers.slice(0, 10).map(s => ({ kind: 'mcp' as const, name: s.server, label: serverName(s.server) })),
    ...d.skills.slice(0, 5).map(s => ({ kind: 'skill' as const, name: s.name, label: `/${s.name}` })),
  ]
  const periods = [...new Set(d.heatmap.map(h => h.period))].sort()
  const cells = new Map(d.heatmap.map(h => [`${h.kind}|${h.name}|${h.period}`, h]))
  const logMax = Math.log1p(Math.max(0, ...d.heatmap.map(h => h.tokens)))

  const empty = d.skills.length + d.mcp_servers.length + d.tools.length === 0

  return (
    <ChartCard
      title="Context injected"
      subtitle="What skills, MCP servers and built-in tools put into Claude's context"
      empty={empty}
      right={
        <div className="flex gap-1">
          {TABS.map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors
                ${tab === k ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-400 hover:text-white'}`}>
              {label}
            </button>
          ))}
        </div>
      }
    >
      {tab === 'skills' && (
        <TokenBars color={COLOR.skill} rows={d.skills.slice(0, 15).map(s => ({
          label: `/${s.name}`, tokens: s.tokens, tip: `${s.uses} (${s.typed} typed / ${s.uses - s.typed} by Claude)`,
        }))} />
      )}

      {tab === 'mcp' && (
        <div className="space-y-6">
          <TokenBars color={COLOR.mcp} rows={d.mcp_servers.map(s => ({
            label: serverName(s.server), tokens: s.tokens, tip: String(s.uses),
          }))} />

          {hmRows.length > 0 && periods.length > 0 && (
            <div className="overflow-x-auto">
              <p className="text-xs text-gray-500 mb-2">Over time (darker = more tokens)</p>
              <div className="grid gap-px" style={{ gridTemplateColumns: `170px repeat(${periods.length}, minmax(12px, 1fr))` }}>
                {hmRows.flatMap(r => [
                  <div key={`${r.kind}|${r.name}`} className="text-xs text-gray-400 truncate pr-2" title={r.label}>{r.label}</div>,
                  ...periods.map(p => {
                    const c = cells.get(`${r.kind}|${r.name}|${p}`)
                    const op = c && logMax > 0 ? Math.max(0.08, Math.log1p(c.tokens) / logMax) : 0
                    return (
                      <div key={`${r.kind}|${r.name}|${p}`} className="h-4 rounded-sm bg-gray-800/40"
                        style={op ? { backgroundColor: `rgba(${COLOR[r.kind]},${op})` } : undefined}
                        title={c ? `${r.label} · ${p} · ${c.uses} uses · ~${fmtTokens(c.tokens)} tokens` : `${r.label} · ${p}`} />
                    )
                  }),
                ])}
              </div>
              <div className="flex justify-between text-xs text-gray-600 mt-1" style={{ paddingLeft: 170 }}>
                <span>{fmtPeriod(periods[0])}</span><span>{fmtPeriod(periods[periods.length - 1])}</span>
              </div>
            </div>
          )}

          {d.mcp_tools.length > 0 && (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-800">
                  {['MCP tool', 'Uses', '~Tokens'].map(h => <th key={h} className={TH}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {d.mcp_tools.slice(0, 12).map(t => (
                  <tr key={`${t.server}|${t.tool}`} className="border-b border-gray-800/50">
                    <td className={`${TD} text-gray-300`}>{serverName(t.server)} / {t.tool}</td>
                    <td className={TD}>{t.uses.toLocaleString()}</td>
                    <td className={TD}>{fmtTokens(t.tokens, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'tools' && (
        <div className="space-y-6">
          <TokenBars color={COLOR.tool} rows={d.tools.slice(0, 15).map(t => ({
            label: t.name, tokens: t.tokens, tip: String(t.uses),
          }))} />
          {d.largest.length > 0 && (
            <div>
              <p className="text-xs text-gray-500 mb-2">Largest single injections</p>
              <ul className="space-y-1">
                {d.largest.slice(0, 5).map((l, i) => (
                  <li key={i} className="flex gap-3 text-xs text-gray-400">
                    <span className="text-gray-600 whitespace-nowrap">{l.date}</span>
                    <span className="text-gray-500 w-10">{l.kind}</span>
                    <span className="text-gray-300 truncate flex-1" title={l.session_id}>
                      {l.kind === 'mcp' ? serverName(l.name) : l.name}
                    </span>
                    <span className="whitespace-nowrap">~{fmtTokens(l.tokens, true)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <p className="text-xs text-gray-700 mt-4">
        ~tokens = characters / 4. Injected context is re-read by every later request in the session (cheaply, via cache).
      </p>
    </ChartCard>
  )
}
