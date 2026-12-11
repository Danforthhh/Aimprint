// Sanity checks for worker/pricing.ts. Run: npm run check:pricing
import assert from 'node:assert/strict'
import { estimateCost, normalizeModel } from '../worker/pricing.ts'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`)

assert.equal(normalizeModel('claude-haiku-4-5-20251001'), 'claude-haiku-4-5')
assert.equal(normalizeModel('claude-opus-5-5[1m]'), 'claude-opus-5-5')
// in 4 + out 20 + read 0.20 + 5m write 5.00
near(estimateCost('claude-opus-5-5', 1e6, 1e6, 1e6, 1e6), 29.20)
near(estimateCost('claude-fable-5-1', 1e6, 0, 1e6, 0), 10.25)
// 1h writes cost 2x input: 1M writes, all 1h, on opus-5-5 = $8 (not $5)
near(estimateCost('claude-opus-5-5', 0, 0, 0, 1e6, 1e6), 8)
// mixed: 600k 5m + 400k 1h on sonnet-5-5 = 0.6*2.5 + 0.4*4
near(estimateCost('claude-sonnet-5-5', 0, 0, 0, 1e6, 4e5), 0.6 * 2.5 + 0.4 * 4)
// 1h part can never exceed the total
near(estimateCost('claude-opus-5-5', 0, 0, 0, 1e6, 5e6), 8)
near(estimateCost('claude-fable-5-2', 1e6, 1e6, 1e6, 0), 48.20)

console.log('pricing checks passed')
