import type { SubagentsData } from '../types'
import { fmtCost } from '../utils/format'
import ChartCard from './ChartCard'

interface Props {
  data: SubagentsData | null
  totalCost: number
}

const TH = 'text-left text-xs text-gray-500 uppercase tracking-wider pb-2 pr-4 whitespace-nowrap'
const TD = 'py-2 pr-4 text-xs text-gray-400 whitespace-nowrap'

export default function SubagentTypesCard({ data, totalCost }: Props) {
  const total = data?.total
  const pct = total && totalCost > 0 ? ` (${((total.cost_usd / totalCost) * 100).toFixed(1)}% of total cost)` : ''
  const byType  = [...(data?.by_type ?? [])].sort((a, b) => b.cost_usd - a.cost_usd)
  const byModel = [...(data?.by_model ?? [])].sort((a, b) => b.cost_usd - a.cost_usd)

  return (
    <ChartCard
      title="Subagent types"
      subtitle={total ? `${total.spawns.toLocaleString()} spawns · ${fmtCost(total.cost_usd)}${pct}` : 'Which agent types you spawn and what they cost'}
      empty={byType.length === 0}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800">
                {['Type', 'Spawns', 'Requests', '~Cost', '$/spawn'].map(h => <th key={h} className={TH}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {byType.map(t => (
                <tr key={t.agent_type} className="border-b border-gray-800/50">
                  <td className={`${TD} text-gray-300 font-medium`}>{t.agent_type}</td>
                  <td className={TD}>{t.spawns.toLocaleString()}</td>
                  <td className={TD}>{t.requests.toLocaleString()}</td>
                  <td className={TD}>{fmtCost(t.cost_usd)}</td>
                  <td className={TD}>{t.spawns > 0 ? fmtCost(t.cost_usd / t.spawns) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800">
                {['Model', 'Requests', '~Cost'].map(h => <th key={h} className={TH}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {byModel.map(m => (
                <tr key={m.model} className="border-b border-gray-800/50">
                  <td className={`${TD} text-gray-300`}>{m.model}</td>
                  <td className={TD}>{m.requests.toLocaleString()}</td>
                  <td className={TD}>{fmtCost(m.cost_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </ChartCard>
  )
}
