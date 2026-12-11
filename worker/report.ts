// Usage-report parity views (ported from Tom's protop devtools/usage_report.py): per-session facts ingest,
// their queries, and the pure aggregations behind /api/trends, /api/subagents and /api/context.
import { buildWhere, type D1Database, type D1PreparedStatement, type TokenRecord, type UsageFilters } from './db'
import { estimateCost, priceFor, DEFAULT_PRICING } from './pricing'

export type Period = 'day' | 'week' | 'month'
const MIN_ACTIVE_S = 5 * 60   // sessions below this are "brief": counted, kept out of min/avg/max

// ─── Backfill (`sync --backfill`) ─────────────────────────────────────────────

/**
 * Backfill path (`sync --backfill`): insert new rows, and on existing rows overwrite the fields older syncs got
 * wrong (1h cache split, cost, worktree project). Touches only token_usage — the caller then runs rebuildRollup,
 * because the rollup's additive upsert cannot absorb an overwrite.
 */
export async function upsertTokenRecordsBackfill(
  db: D1Database,
  userId: string,
  records: TokenRecord[],
): Promise<{ inserted: number; skipped: number }> {
  const stmts = records.map(r => db.prepare(
    `INSERT INTO token_usage
      (request_id, user_id, session_id, timestamp, date, machine, project, cwd,
       model, entrypoint, git_branch, ticket,
       input_tokens, output_tokens, cache_read, cache_creation, cache_creation_1h, is_sidechain, cost_usd,
       request_category)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT (request_id, user_id) DO UPDATE SET
       cache_creation    = excluded.cache_creation,
       cache_creation_1h = excluded.cache_creation_1h,
       cost_usd          = excluded.cost_usd,
       project           = excluded.project
     WHERE token_usage.cache_creation_1h IS NOT excluded.cache_creation_1h OR token_usage.cost_usd <> excluded.cost_usd
        OR token_usage.project <> excluded.project OR token_usage.cache_creation <> excluded.cache_creation`
  ).bind(
    r.request_id, userId, r.session_id, r.timestamp, r.date,
    r.machine, r.project, r.cwd ?? null, r.model, r.entrypoint ?? null,
    r.git_branch ?? null, r.ticket ?? null,
    r.input_tokens, r.output_tokens, r.cache_read, r.cache_creation, r.cache_creation_1h,
    r.is_sidechain, r.cost_usd,
    r.request_category ?? '',
  ))
  for (let i = 0; i < stmts.length; i += 500) await db.batch(stmts.slice(i, i + 500))
  return { inserted: records.length, skipped: 0 }
}

/**
 * Rebuilds one user's usage_rollup from token_usage for dates >= since (the oldest date the backfill re-sent:
 * older rows did not change), then reprices those rows from token sums (token_usage.cost_usd can be stale:
 * `npm run reprice` only ever repriced the rollup). Scoping matters on the D1 free tier: every rollup row deleted
 * and re-inserted costs ~6 rows written with its indexes. One db.batch = one transaction.
 */
export async function rebuildRollup(db: D1Database, userId: string, since: string, repriceSql: string[]): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM usage_rollup WHERE user_id = ? AND date >= ?').bind(userId, since),
    db.prepare(
      `INSERT INTO usage_rollup
        (user_id, session_id, date, model, is_sidechain, request_category, machine, project, ticket,
         git_branch, last_timestamp, requests, input_tokens, output_tokens, cache_read, cache_creation,
         cache_creation_1h, cost_usd)
       SELECT user_id, session_id, date, model, is_sidechain, request_category, machine, project, COALESCE(ticket, ''),
              MIN(git_branch), MAX(timestamp), COUNT(*), SUM(input_tokens), SUM(output_tokens), SUM(cache_read),
              SUM(cache_creation), SUM(COALESCE(cache_creation_1h, 0)), SUM(cost_usd)
       FROM token_usage WHERE user_id = ? AND date >= ?
       GROUP BY session_id, date, model, is_sidechain, request_category, machine, project, COALESCE(ticket, '')`
    ).bind(userId, since),
    ...repriceSql.map(sql => db.prepare(sql).bind(userId, since)),
    db.prepare("UPDATE users SET backfilled_at = datetime('now') WHERE user_id = ?").bind(userId),
  ])
}

// ─── Facts ingest ─────────────────────────────────────────────────────────────

export interface AgentDayRow {
  date: string; agent_type: string; model: string; spawns: number; requests: number
  input_tokens: number; output_tokens: number; cache_read: number; cache_creation: number
  cache_creation_1h: number; cost_usd: number
}
export interface ToolDayRow {
  date: string; kind: 'skill' | 'mcp' | 'tool'; name: string
  uses: number; chars: number; typed: number; max_chars: number
}
export interface SessionFacts {
  session_id: string
  title?: string
  days: { date: string; active_s: number }[]
  agents: AgentDayRow[]
  tools: ToolDayRow[]
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const n = (v: unknown, max = 1e12) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : 0)
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

/** Validates untrusted facts from the sync agent; agent cost is always recomputed here, never taken from the client. */
export function sanitizeFacts(raw: unknown): SessionFacts[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 200).flatMap((f: Record<string, unknown>) => {
    const sid = str(f?.['session_id'], 256)
    if (!sid || !/^[\w-]+$/.test(sid)) return []
    const arr = (k: string, cap: number) => (Array.isArray(f[k]) ? (f[k] as Record<string, unknown>[]).slice(0, cap) : [])
    return [{
      session_id: sid,
      title: str(f['title'], 200) || undefined,
      days: arr('days', 400).filter(d => DATE_RE.test(str(d?.['date'], 10)))
        .map(d => ({ date: str(d['date'], 10), active_s: n(d['active_s'], 86400) })),
      agents: arr('agents', 2000).filter(a => DATE_RE.test(str(a?.['date'], 10))).map(a => {
        const model = str(a['model'], 128) || 'unknown'
        const cc = n(a['cache_creation']), cc1h = Math.min(n(a['cache_creation_1h']), cc)
        const r = { input_tokens: n(a['input_tokens']), output_tokens: n(a['output_tokens']), cache_read: n(a['cache_read']) }
        return {
          date: str(a['date'], 10), agent_type: str(a['agent_type'], 64) || '?', model,
          spawns: n(a['spawns'], 1e6), requests: n(a['requests'], 1e7), ...r,
          cache_creation: cc, cache_creation_1h: cc1h,
          cost_usd: estimateCost(model, r.input_tokens, r.output_tokens, r.cache_read, cc, cc1h),
        }
      }),
      tools: arr('tools', 5000).filter(t => DATE_RE.test(str(t?.['date'], 10))
        && ['skill', 'mcp', 'tool'].includes(str(t['kind'], 8)) && str(t['name'], 200))
        .map(t => ({
          date: str(t['date'], 10), kind: str(t['kind'], 8) as ToolDayRow['kind'], name: str(t['name'], 200),
          uses: n(t['uses'], 1e7), chars: n(t['chars']), typed: n(t['typed'], 1e7), max_chars: n(t['max_chars']),
        })),
    }]
  })
}

/** Every row carries absolute values, so each statement overwrites — retries and re-sends are idempotent. */
export async function upsertFacts(db: D1Database, userId: string, facts: SessionFacts[]): Promise<number> {
  const now = new Date().toISOString()
  const stmts: D1PreparedStatement[] = []
  for (const f of facts) {
    if (f.title) stmts.push(db.prepare(
      `INSERT INTO session_meta (session_id, user_id, category, category_source, title, updated_at)
       VALUES (?, ?, 'other', 'auto', ?, ?)
       ON CONFLICT (session_id, user_id) DO UPDATE SET title = excluded.title
       WHERE session_meta.title IS NOT excluded.title`
    ).bind(f.session_id, userId, f.title, now))
    for (const d of f.days) stmts.push(db.prepare(
      `INSERT INTO session_day (user_id, session_id, date, active_s) VALUES (?,?,?,?)
       ON CONFLICT (user_id, session_id, date) DO UPDATE SET active_s = excluded.active_s
       WHERE session_day.active_s <> excluded.active_s`
    ).bind(userId, f.session_id, d.date, d.active_s))
    for (const a of f.agents) stmts.push(db.prepare(
      `INSERT INTO agent_day (user_id, session_id, date, agent_type, model, spawns, requests, input_tokens,
         output_tokens, cache_read, cache_creation, cache_creation_1h, cost_usd)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT (user_id, session_id, date, agent_type, model) DO UPDATE SET
         spawns = excluded.spawns, requests = excluded.requests, input_tokens = excluded.input_tokens,
         output_tokens = excluded.output_tokens, cache_read = excluded.cache_read,
         cache_creation = excluded.cache_creation, cache_creation_1h = excluded.cache_creation_1h,
         cost_usd = excluded.cost_usd
       WHERE agent_day.requests <> excluded.requests OR agent_day.spawns <> excluded.spawns
          OR agent_day.cost_usd <> excluded.cost_usd`
    ).bind(userId, f.session_id, a.date, a.agent_type, a.model, a.spawns, a.requests, a.input_tokens,
      a.output_tokens, a.cache_read, a.cache_creation, a.cache_creation_1h, a.cost_usd))
    for (const t of f.tools) stmts.push(db.prepare(
      `INSERT INTO tool_day (user_id, session_id, date, kind, name, uses, chars, typed, max_chars)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT (user_id, session_id, date, kind, name) DO UPDATE SET
         uses = excluded.uses, chars = excluded.chars, typed = excluded.typed, max_chars = excluded.max_chars
       WHERE tool_day.uses <> excluded.uses OR tool_day.chars <> excluded.chars OR tool_day.typed <> excluded.typed`
    ).bind(userId, f.session_id, t.date, t.kind, t.name, t.uses, t.chars, t.typed, t.max_chars))
  }
  for (let i = 0; i < stmts.length; i += 500) await db.batch(stmts.slice(i, i + 500))
  return stmts.length
}

// ─── Queries ──────────────────────────────────────────────────────────────────

function sinceDate(f: UsageFilters): string | null {
  return f.days && f.days > 0 ? new Date(Date.now() - f.days * 86400_000).toISOString().slice(0, 10) : null
}

/**
 * WHERE for the per-session fact tables (alias `x`): user + date window, and every dashboard filter applied by
 * keeping only sessions that match it in usage_rollup. A model filter therefore means "sessions that used it".
 */
function factWhere(f: UsageFilters): { clause: string; bindings: unknown[] } {
  const since = sinceDate(f)
  const conds = ['x.user_id = ?']
  const bindings: unknown[] = [f.userId]
  if (since) { conds.push('x.date >= ?'); bindings.push(since) }
  if ([f.project, f.model, f.machine, f.category, f.ticket].some(v => v && v !== 'all')) {
    const w = buildWhere(f)
    conds.push(`x.session_id IN (SELECT tu.session_id FROM usage_rollup tu
      LEFT JOIN session_meta sm ON tu.session_id = sm.session_id AND tu.user_id = sm.user_id WHERE ${w.clause})`)
    bindings.push(...w.bindings)
  }
  return { clause: conds.join(' AND '), bindings }
}

export interface GrainRow {
  date: string; session_id: string; model: string; is_sidechain: number
  requests: number; output: number; cache_read: number; cost_usd: number
}

/** Rollup at (date, session, model, sidechain) grain — the raw material for trends. */
export async function queryRollupGrain(db: D1Database, f: UsageFilters): Promise<GrainRow[]> {
  const { clause, bindings } = buildWhere(f)
  const r = await db.prepare(
    `SELECT tu.date, tu.session_id, tu.model, tu.is_sidechain, SUM(tu.requests) AS requests,
            SUM(tu.output_tokens) AS output, SUM(tu.cache_read) AS cache_read, SUM(tu.cost_usd) AS cost_usd
     FROM usage_rollup tu
     LEFT JOIN session_meta sm ON tu.session_id = sm.session_id AND tu.user_id = sm.user_id
     WHERE ${clause}
     GROUP BY tu.date, tu.session_id, tu.model, tu.is_sidechain`
  ).bind(...bindings).all<GrainRow>()
  return r.results
}

export async function queryCacheReadByModel(db: D1Database, f: UsageFilters) {
  const { clause, bindings } = buildWhere(f)
  const r = await db.prepare(
    `SELECT tu.model, SUM(tu.cache_read) AS cache_read FROM usage_rollup tu
     LEFT JOIN session_meta sm ON tu.session_id = sm.session_id AND tu.user_id = sm.user_id
     WHERE ${clause} GROUP BY tu.model`
  ).bind(...bindings).all<{ model: string; cache_read: number }>()
  return r.results
}

export type SessionDayRow = { session_id: string; date: string; active_s: number }
export async function querySessionDays(db: D1Database, f: UsageFilters): Promise<SessionDayRow[]> {
  const { clause, bindings } = factWhere(f)
  return (await db.prepare(`SELECT x.session_id, x.date, x.active_s FROM session_day x WHERE ${clause}`)
    .bind(...bindings).all<SessionDayRow>()).results
}

export type AgentAggRow = { date: string; agent_type: string; model: string; spawns: number; requests: number; output: number; cost_usd: number }
export async function queryAgentDays(db: D1Database, f: UsageFilters): Promise<AgentAggRow[]> {
  const { clause, bindings } = factWhere(f)
  return (await db.prepare(
    `SELECT x.date, x.agent_type, x.model, SUM(x.spawns) AS spawns, SUM(x.requests) AS requests,
            SUM(x.output_tokens) AS output, SUM(x.cost_usd) AS cost_usd
     FROM agent_day x WHERE ${clause} GROUP BY x.date, x.agent_type, x.model`
  ).bind(...bindings).all<AgentAggRow>()).results
}

export type ToolAggRow = { date: string; kind: string; name: string; uses: number; chars: number; typed: number }
export type LargestRow = { date: string; kind: string; name: string; max_chars: number; session_id: string }
export async function queryToolDays(db: D1Database, f: UsageFilters): Promise<{ rows: ToolAggRow[]; largest: LargestRow[] }> {
  const { clause, bindings } = factWhere(f)
  const [rows, largest] = await Promise.all([
    db.prepare(
      `SELECT x.date, x.kind, x.name, SUM(x.uses) AS uses, SUM(x.chars) AS chars, SUM(x.typed) AS typed
       FROM tool_day x WHERE ${clause} GROUP BY x.date, x.kind, x.name`
    ).bind(...bindings).all<ToolAggRow>(),
    db.prepare(
      `SELECT x.date, x.kind, x.name, x.max_chars, x.session_id FROM tool_day x WHERE ${clause}
       ORDER BY x.max_chars DESC LIMIT 5`
    ).bind(...bindings).all<LargestRow>(),
  ])
  return { rows: rows.results, largest: largest.results }
}

// ─── Aggregations (pure) ──────────────────────────────────────────────────────

export function periodKey(date: string, period: Period): string {
  if (period === 'day') return date
  if (period === 'month') return date.slice(0, 7)
  // ISO week: shift to the Thursday of the date's week; its year owns the week
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3)
  const week = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400_000 / 7) + 1
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

const mam = (v: number[]): [number, number, number] | null =>
  v.length ? [Math.min(...v), v.reduce((a, b) => a + b, 0) / v.length, Math.max(...v)] : null

export interface TrendPoint {
  period: string; cost_usd: number; requests: number; output: number
  cache_read_cost_usd: number; sub_cost_usd: number; spawns: number
  sessions: number; brief: number
  active_s: [number, number, number] | null
  session_cost: [number, number, number] | null
}

/**
 * Per period: cost/throughput totals, subagent share, and the session spread. A session counts once per period
 * with that period's activity and cost. Sessions with < 5 min activity are "brief" and kept out of min/avg/max;
 * sessions with no activity facts at all (synced before facts existed) still count in the cost spread.
 */
export function buildTrends(grain: GrainRow[], days: SessionDayRow[], agents: AgentAggRow[], period: Period): TrendPoint[] {
  type Acc = Omit<TrendPoint, 'period' | 'sessions' | 'brief' | 'active_s' | 'session_cost'> & { sess: Map<string, { act: number | null; cost: number }> }
  const acc = new Map<string, Acc>()
  const get = (date: string) => {
    const k = periodKey(date, period)
    let a = acc.get(k)
    if (!a) acc.set(k, a = { cost_usd: 0, requests: 0, output: 0, cache_read_cost_usd: 0, sub_cost_usd: 0, spawns: 0, sess: new Map() })
    return a
  }
  for (const g of grain) {
    const a = get(g.date)
    a.cost_usd += g.cost_usd; a.requests += g.requests; a.output += g.output
    a.cache_read_cost_usd += g.cache_read * (priceFor(g.model) ?? DEFAULT_PRICING).cacheRead / 1e6
    if (g.is_sidechain) a.sub_cost_usd += g.cost_usd
    const s = a.sess.get(g.session_id) ?? { act: null, cost: 0 }
    s.cost += g.cost_usd
    a.sess.set(g.session_id, s)
  }
  for (const d of days) {
    const a = get(d.date)
    const s = a.sess.get(d.session_id) ?? { act: null, cost: 0 }
    s.act = (s.act ?? 0) + d.active_s
    a.sess.set(d.session_id, s)
  }
  for (const r of agents) get(r.date).spawns += r.spawns
  return [...acc.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([period, { sess, ...a }]) => {
    const all = [...sess.values()]
    const subst = all.filter(s => s.act === null || s.act >= MIN_ACTIVE_S)
    return {
      period, ...a,
      sessions: subst.length,
      brief: all.length - subst.length,
      active_s: mam(subst.filter(s => s.act !== null).map(s => s.act as number)),
      session_cost: mam(subst.map(s => s.cost)),
    }
  })
}

export function buildSubagents(rows: AgentAggRow[]) {
  const total = { spawns: 0, requests: 0, output: 0, cost_usd: 0 }
  const byType = new Map<string, typeof total>()
  const byModel = new Map<string, { requests: number; cost_usd: number }>()
  for (const r of rows) {
    const t = byType.get(r.agent_type) ?? { spawns: 0, requests: 0, output: 0, cost_usd: 0 }
    byType.set(r.agent_type, t)
    for (const b of [total, t]) {
      b.spawns += r.spawns; b.requests += r.requests; b.output += r.output; b.cost_usd += r.cost_usd
    }
    const m = byModel.get(r.model) ?? { requests: 0, cost_usd: 0 }
    m.requests += r.requests; m.cost_usd += r.cost_usd
    byModel.set(r.model, m)
  }
  return {
    total,
    by_type: [...byType].map(([agent_type, b]) => ({ agent_type, ...b })).sort((a, b) => b.cost_usd - a.cost_usd),
    by_model: [...byModel].map(([model, b]) => ({ model, ...b })).filter(m => m.requests > 0).sort((a, b) => b.cost_usd - a.cost_usd),
  }
}

const tok = (chars: number) => Math.round(chars / 4)

export function buildContext(rows: ToolAggRow[], largest: LargestRow[], period: Period) {
  const sum = <T extends object>(m: Map<string, T & { uses: number; chars: number }>, k: string, init: T, r: ToolAggRow) => {
    const b = m.get(k) ?? { ...init, uses: 0, chars: 0 }
    b.uses += r.uses; b.chars += r.chars
    m.set(k, b)
    return b
  }
  const skills = new Map<string, { typed: number; uses: number; chars: number }>()
  const servers = new Map<string, { uses: number; chars: number }>()
  const mcpTools = new Map<string, { uses: number; chars: number }>()
  const tools = new Map<string, { uses: number; chars: number }>()
  const heat = new Map<string, { uses: number; chars: number }>()
  for (const r of rows) {
    if (r.kind === 'skill') {
      sum(skills, r.name, { typed: 0 }, r).typed += r.typed
      sum(heat, `${periodKey(r.date, period)}\u0000skill\u0000${r.name}`, {}, r)
    } else if (r.kind === 'mcp') {
      const server = r.name.split('/')[0]
      sum(servers, server, {}, r)
      sum(mcpTools, r.name, {}, r)
      sum(heat, `${periodKey(r.date, period)}\u0000mcp\u0000${server}`, {}, r)
    } else sum(tools, r.name, {}, r)
  }
  const out = <T extends { chars: number }>(m: Map<string, T>, f: (k: string, v: T) => object) =>
    [...m].sort(([, a], [, b]) => b.chars - a.chars).map(([k, v]) => f(k, v))
  return {
    skills: out(skills, (name, v) => ({ name, uses: v.uses, typed: v.typed, tokens: tok(v.chars) })),
    mcp_servers: out(servers, (server, v) => ({ server, uses: v.uses, tokens: tok(v.chars) })),
    mcp_tools: out(mcpTools, (name, v) => {
      const i = name.indexOf('/')
      return { server: name.slice(0, i), tool: name.slice(i + 1), uses: v.uses, tokens: tok(v.chars) }
    }),
    tools: out(tools, (name, v) => ({ name, uses: v.uses, tokens: tok(v.chars) })),
    heatmap: out(heat, (k, v) => {
      const [p, kind, name] = k.split('\u0000')
      return { period: p, kind, name, uses: v.uses, tokens: tok(v.chars) }
    }),
    largest: largest.map(l => ({ date: l.date, kind: l.kind, name: l.name, tokens: tok(l.max_chars), session_id: l.session_id })),
  }
}

/** Real $ saved by cache reads vs paying full input price, per model. */
export function cacheSavings(rows: { model: string; cache_read: number }[]): number {
  return rows.reduce((s, r) => {
    const p = priceFor(r.model) ?? DEFAULT_PRICING
    return s + r.cache_read * (p.input - p.cacheRead) / 1e6
  }, 0)
}
