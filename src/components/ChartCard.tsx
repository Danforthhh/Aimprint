// Shared card shell + tooltip box for the trend / context charts.
import type { ReactNode } from 'react'

interface Props {
  title: string
  subtitle: string
  empty: boolean
  right?: ReactNode
  children: ReactNode
}

export default function ChartCard({ title, subtitle, empty, right, children }: Props) {
  return (
    <div className="card">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-gray-400 uppercase tracking-wider">{title}</h3>
        {right}
      </div>
      <p className="text-xs text-gray-600 mt-1 mb-4">{subtitle}</p>
      {empty ? (
        <p className="text-sm text-gray-600 text-center py-6">
          No data yet — run <code className="text-gray-400">npx @danforthh/aimprint-sync --backfill</code> once
        </p>
      ) : children}
    </div>
  )
}

export function TipBox({ label, rows }: { label: string; rows: [string, string][] }) {
  return (
    <div className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-xs">
      <p className="text-gray-200 mb-1">{label}</p>
      {rows.map(([k, v]) => (
        <p key={k} className="text-gray-400">{k}: <span className="text-gray-200">{v}</span></p>
      ))}
    </div>
  )
}

export const AXIS_TICK = { fill: '#6b7280', fontSize: 11 }
