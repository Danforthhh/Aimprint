import type { ModelPrice } from '../types'

interface Props {
  pricing: Record<string, ModelPrice>
  unpriced: string[]
}

const COLS = ['Model', 'Input', 'Output', 'Cache read', 'Cache write 5m', 'Cache write 1h']
const usd = (n: number) => `$${n.toFixed(2)}`

export default function PricingReferenceCard({ pricing, unpriced }: Props) {
  const models = Object.entries(pricing)
  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-medium text-gray-400 uppercase tracking-wider">
          API pricing reference <span className="normal-case text-gray-600">($ / 1M tokens)</span>
        </h3>
        <a
          href="https://www.anthropic.com/pricing"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-gray-600 hover:text-gray-400 transition-colors"
        >
          anthropic.com/pricing ↗
        </a>
      </div>
      {models.length === 0 ? (
        <p className="text-sm text-gray-600 text-center py-6">Pricing not available</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800">
                {COLS.map(h => (
                  <th key={h} className="text-left text-xs text-gray-500 uppercase tracking-wider pb-2 pr-6 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {models.map(([model, p]) => (
                <tr key={model} className="border-b border-gray-800/40">
                  <td className="py-2 pr-6 text-xs text-gray-300 font-medium whitespace-nowrap">{model}</td>
                  <td className="py-2 pr-6 text-xs text-gray-400 whitespace-nowrap">{usd(p.input)}</td>
                  <td className="py-2 pr-6 text-xs text-gray-400 whitespace-nowrap">{usd(p.output)}</td>
                  <td className="py-2 pr-6 text-xs text-green-600 whitespace-nowrap">{usd(p.cacheRead)}</td>
                  <td className="py-2 pr-6 text-xs text-gray-400 whitespace-nowrap">{usd(p.cacheCreation)}</td>
                  <td className="py-2 text-xs text-gray-400 whitespace-nowrap">{usd(p.cacheCreation1h)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {unpriced.length > 0 && (
        <p className="text-xs text-amber-500 mt-3">Unpriced models (costed at Sonnet 4.6 rates): {unpriced.join(', ')}</p>
      )}
      <p className="text-xs text-gray-700 mt-3">Cache read is billed at 2.5–10% of input — most of your token volume is cache reads from the system prompt.</p>
    </div>
  )
}
