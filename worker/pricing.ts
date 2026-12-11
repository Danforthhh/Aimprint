// Estimated API cost per 1M tokens (USD)
// Updated: 2026-12-11 from platform.claude.com/docs/en/about-claude/pricing. Subscription billing differs —
// these are "API equivalent" estimates.

export interface ModelPricing {
  input: number
  output: number
  cacheRead: number
  cacheCreation: number    // 5-minute-TTL cache write (1.25x input)
  cacheCreation1h: number  // 1-hour-TTL cache write (2x input) — Claude Code writes almost all of its cache at 1h
}

// Cache writes follow the uniform 1.25x (5m) / 2x (1h) of input; cache reads are 0.1x input unless the
// pricing page lists a lower rate (fable-5-2, fable-5-1, opus-5-5, sonnet-5-5).
const row = (input: number, output: number, cacheRead = input * 0.1): ModelPricing =>
  ({ input, output, cacheRead, cacheCreation: input * 1.25, cacheCreation1h: input * 2 })

export const PRICING: Record<string, ModelPricing> = {
  'claude-fable-5-2':  row(8.00, 40.00, 0.20),
  'claude-mythos-5-2': row(8.00, 40.00, 0.20),
  'claude-fable-5-1':  row(10.00, 50.00, 0.25),
  'claude-mythos-5-1': row(10.00, 50.00, 0.25),
  'claude-fable-5':    row(10.00, 50.00),
  'claude-mythos-5':   row(10.00, 50.00),
  'claude-opus-5-5':   row(4.00, 20.00, 0.20),
  'claude-opus-5':     row(5.00, 25.00),
  'claude-opus-4-8':   row(5.00, 25.00),
  'claude-opus-4-7':   row(5.00, 25.00),
  'claude-opus-4-6':   row(5.00, 25.00),
  'claude-opus-4-5':   row(5.00, 25.00),
  'claude-opus-4-1':   row(15.00, 75.00),
  'claude-opus-4':     row(15.00, 75.00),
  'claude-sonnet-5-5': row(2.00, 10.00, 0.10),
  'claude-sonnet-5':   row(2.00, 10.00),
  'claude-sonnet-4-6': row(3.00, 15.00),
  'claude-sonnet-4-5': row(3.00, 15.00),
  'claude-sonnet-4':   row(3.00, 15.00),
  // ponytail: Haiku 5.5 is $0.50/$2.50 for prompts over 100K tokens; per-request prompt size is not
  // modeled, so long Haiku prompts are underpriced. Cache read assumed at the uniform 0.1x.
  'claude-haiku-5-5':  row(0.10, 0.50),
  'claude-haiku-4-5':  row(1.00, 5.00),
}

export const DEFAULT_PRICING: ModelPricing = row(3.00, 15.00)

/** Strips a trailing `[1m]` context suffix and `-YYYYMMDD` date suffix: 'claude-haiku-4-5-20251001' → 'claude-haiku-4-5'. */
export function normalizeModel(model: string): string {
  return model.trim().replace(/\[1m\]$/i, '').trim().replace(/-\d{8}$/, '')
}

export function priceFor(model: string): ModelPricing | null {
  return PRICING[normalizeModel(model)] ?? null
}

/** cacheCreation is the TOTAL cache-write tokens; cacheCreation1h is the part of it written at the 1h TTL. */
export function estimateCost(
  model: string,
  input: number,
  output: number,
  cacheRead: number,
  cacheCreation: number,
  cacheCreation1h = 0,
): number {
  const p = priceFor(model) ?? DEFAULT_PRICING
  if (!priceFor(model) && model) console.warn(`[pricing] Unknown model "${model}" — using default Sonnet rates`)
  const w1h = Math.min(cacheCreation1h, cacheCreation)
  return (input * p.input + output * p.output + cacheRead * p.cacheRead
    + (cacheCreation - w1h) * p.cacheCreation + w1h * p.cacheCreation1h) / 1_000_000
}

/**
 * SQL that recomputes usage_rollup.cost_usd from token sums for every priced model.
 * scoped → statements limited to one user and dates >= since: bind (userId, since). Otherwise all users, all dates.
 * Stored model ids are raw from the logs; also matches the `[1m]` and `-YYYYMMDD` forms normalizeModel strips.
 * D1 caps GLOB patterns at 50 bytes, so the date suffix is matched on substr() rather than one long pattern.
 */
export function repriceSql(scoped: boolean): string[] {
  return Object.entries(PRICING).map(([id, p]) => {
    if (!/^[\w.-]+$/.test(id)) throw new Error(`Bad model id "${id}"`)
    // ponytail: a combined "-YYYYMMDD[1m]" form is not matched; add it if it ever shows up in the data.
    const dated = `(substr(model, 1, ${id.length + 1}) = '${id}-' AND substr(model, ${id.length + 2}) GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]')`
    return `UPDATE usage_rollup SET cost_usd = (input_tokens*${p.input} + output_tokens*${p.output} + cache_read*${p.cacheRead}` +
      ` + (cache_creation - cache_creation_1h)*${p.cacheCreation} + cache_creation_1h*${p.cacheCreation1h}) / 1000000.0 ` +
      `WHERE ${scoped ? 'user_id = ? AND date >= ? AND ' : ''}(model = '${id}' OR model = '${id}[1m]' OR ${dated});`
  })
}
