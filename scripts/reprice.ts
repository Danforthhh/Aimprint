// Generates worker/reprice.sql: recomputes usage_rollup.cost_usd from the current PRICING table (all users).
// Usage: npx tsx scripts/reprice.ts
// Only usage_rollup is repriced — raw token_usage.cost_usd is no longer read by any dashboard query.
import { writeFileSync } from 'node:fs'
import { repriceSql } from '../worker/pricing.ts'

const sql = repriceSql(false)
writeFileSync('worker/reprice.sql', sql.join('\n') + '\n')
console.log(sql.join('\n'))
console.log('\nWrote worker/reprice.sql. Apply with:')
console.log('  npx wrangler d1 execute aimprint-db --remote --config worker/wrangler.toml --file worker/reprice.sql')
