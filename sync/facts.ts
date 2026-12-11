/**
 * Per-session facts for the usage-report views: activity time, subagent spend by agent type, and skill / MCP /
 * built-in tool context. Lines arrive incrementally (same byte cursors as token records); the accumulated state
 * lives in ~/.claude-tracker/facts.json so a Stop-hook run only parses new lines. Only rows whose value changed
 * since the last successful send are posted, as ABSOLUTE values — the Worker overwrites, so retries are safe.
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const STATE_FILE = path.join(os.homedir(), '.claude-tracker', 'facts.json')
const IDLE_GAP_MS = 15 * 60_000          // gaps longer than this are idle, not work (matches usage_report.py)
const PRUNE_AFTER_MS = 45 * 86400_000    // drop state of sessions untouched this long (Claude Code keeps ~30 days)
const SKILL_MARKER = 'Base directory for this skill: '

interface AgentRow { spawns: number; requests: number; input_tokens: number; output_tokens: number; cache_read: number; cache_creation: number; cache_creation_1h: number }
interface ToolRow { uses: number; chars: number; typed: number; max_chars: number }
interface AgentFile { type: string; spawned: boolean; lastKey: string }
interface SessState {
  title?: string
  customTitle?: boolean
  iv: [number, number][]               // merged activity intervals (ms), sorted
  pending: Record<string, string>      // tool_use id → tools row key awaiting its tool_result
  skillIds: string[]                   // Skill tool_use ids: a skill load pointing at one was model-invoked
  agentFiles: Record<string, AgentFile>
  agents: Record<string, AgentRow>     // `${date}|${type}|${model}`
  tools: Record<string, ToolRow>       // `${date}|${kind}|${name}`
  sent: Record<string, string>         // row key → JSON of the value last posted
  touched: number
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Line = any

export interface FactsPayload {
  session_id: string
  title?: string
  days: { date: string; active_s: number }[]
  agents: (AgentRow & { date: string; agent_type: string; model: string })[]
  tools: (ToolRow & { date: string; kind: string; name: string })[]
}

/** Worktrees live in <repo>/.claude/worktrees/<name>: attribute them to <repo>, not to the worktree name. */
export function projectName(cwd: string): string {
  const m = cwd.match(/^(.*?)[\\/]\.claude[\\/]worktrees[\\/]/)
  return (m ? m[1] : cwd).split(/[\\/]/).filter(Boolean).pop() ?? 'unknown'
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

function contentChars(c: unknown): number {
  if (typeof c === 'string') return c.length
  if (Array.isArray(c)) return c.reduce((s, b) => s + (b && typeof b === 'object' && typeof b.text === 'string' ? b.text.length : 0), 0)
  return 0
}
function firstText(c: unknown): string {
  if (typeof c === 'string') return c
  if (Array.isArray(c)) for (const b of c) if (b?.type === 'text' && typeof b.text === 'string') return b.text
  return ''
}

/** Adds one timestamp to merged intervals: a stamp within IDLE_GAP of an interval extends it. */
export function addStamp(iv: [number, number][], t: number): void {
  let i = iv.findIndex(([s, e]) => t >= s - IDLE_GAP_MS && t <= e + IDLE_GAP_MS)
  if (i < 0) {
    iv.push([t, t])
    iv.sort((a, b) => a[0] - b[0])
    return
  }
  iv[i] = [Math.min(iv[i][0], t), Math.max(iv[i][1], t)]
  // the grown interval may now reach its neighbours
  while (i > 0 && iv[i][0] - iv[i - 1][1] <= IDLE_GAP_MS) { iv[i - 1] = [iv[i - 1][0], Math.max(iv[i - 1][1], iv[i][1])]; iv.splice(i, 1); i-- }
  while (i < iv.length - 1 && iv[i + 1][0] - iv[i][1] <= IDLE_GAP_MS) { iv[i] = [iv[i][0], Math.max(iv[i][1], iv[i + 1][1])]; iv.splice(i + 1, 1) }
}

/** Active seconds per UTC day; an interval crossing midnight is split. Days with only idle stamps report 0. */
export function activeByDay(iv: [number, number][]): Map<string, number> {
  const out = new Map<string, number>()
  for (const [s, e] of iv) {
    let a = s
    out.set(day(a), out.get(day(a)) ?? 0)
    while (a < e) {
      const midnight = Date.UTC(new Date(a).getUTCFullYear(), new Date(a).getUTCMonth(), new Date(a).getUTCDate() + 1)
      const b = Math.min(e, midnight)
      out.set(day(a), (out.get(day(a)) ?? 0) + (b - a) / 1000)
      a = b
    }
  }
  return out
}

export class Facts {
  sessions: Record<string, SessState> = {}
  private dirtySids = new Set<string>()
  readonly hadState: boolean

  constructor(fresh: boolean) {
    this.hadState = fs.existsSync(STATE_FILE)
    if (fresh || !this.hadState) return
    try { this.sessions = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).sessions ?? {} } catch { this.sessions = {} }
  }

  private sess(sid: string): SessState {
    return this.sessions[sid] ??= { iv: [], pending: {}, skillIds: [], agentFiles: {}, agents: {}, tools: {}, sent: {}, touched: 0 }
  }

  private bumpTool(s: SessState, date: string, kind: string, name: string, typed = 0): string {
    const key = `${date}|${kind}|${name}`
    const r = s.tools[key] ??= { uses: 0, chars: 0, typed: 0, max_chars: 0 }
    r.uses++
    r.typed += typed
    return key
  }

  private addChars(s: SessState, key: string, chars: number) {
    const r = s.tools[key]
    if (!r) return
    r.chars += chars
    r.max_chars = Math.max(r.max_chars, chars)
  }

  /** Feed one parsed JSONL line. fileKey identifies the transcript file; isSub = subagents/agent-*.jsonl. */
  ingest(d: Line, fileKey: string, isSub: boolean): void {
    const sid: string = d?.sessionId
    if (!sid) return
    const s = this.sess(sid)
    this.dirtySids.add(sid)
    const ms = d.timestamp ? new Date(d.timestamp).getTime() : NaN
    if (!isNaN(ms)) { addStamp(s.iv, ms); s.touched = Math.max(s.touched, ms) }
    const date = isNaN(ms) ? undefined : day(ms)

    if (d.type === 'custom-title' && d.customTitle) { s.title = String(d.customTitle).slice(0, 200); s.customTitle = true; return }
    if (d.type === 'ai-title' && d.aiTitle && !s.customTitle) { s.title = String(d.aiTitle).slice(0, 200); return }

    const content = d.message?.content
    if (d.type === 'user') {
      if (d.isMeta && date) {
        const first = firstText(content)
        if (first.startsWith(SKILL_MARKER)) {
          const line0 = first.slice(SKILL_MARKER.length).split('\n')[0].trim().replace(/[\\/]+$/, '')
          const name = line0.split(/[\\/]+/).pop() || '?'
          const typed = s.skillIds.includes(d.sourceToolUseID) ? 0 : 1
          this.addChars(s, this.bumpTool(s, date, 'skill', name, typed), contentChars(content))
        }
      }
      if (Array.isArray(content)) for (const b of content) {
        if (b?.type !== 'tool_result' || !(b.tool_use_id in s.pending)) continue
        this.addChars(s, s.pending[b.tool_use_id], contentChars(b.content))
        delete s.pending[b.tool_use_id]
      }
      return
    }
    if (d.type !== 'assistant') return

    if (Array.isArray(content) && date) for (const b of content) {
      if (b?.type !== 'tool_use') continue
      const name: string = b.name ?? '?'
      if (name === 'Skill') { s.skillIds = [...s.skillIds.slice(-199), b.id]; continue }   // its weight is the skill load
      const key = name.startsWith('mcp__')
        ? this.bumpTool(s, date, 'mcp', (([server, ...rest]) => `${server}/${rest.join('__') || '?'}`)(name.slice(5).split('__')))
        : this.bumpTool(s, date, 'tool', name)
      if (b.id) s.pending[b.id] = key
    }

    if (!isSub) return
    const af = s.agentFiles[fileKey] ??= { type: '?', spawned: false, lastKey: '' }
    if (af.type === '?' && d.attributionAgent) af.type = String(d.attributionAgent).slice(0, 64)
    const u = d.message?.usage
    const model: string = d.message?.model ?? ''
    if (!u || !date || !model || model.startsWith('<')) return
    const reqKey = `${d.requestId}|${d.message?.id}`
    if (reqKey === af.lastKey) return   // streamed records repeat the same usage for one request
    af.lastKey = reqKey
    const total = u.cache_creation_input_tokens ?? 0
    const r = s.agents[`${date}|${af.type}|${model}`] ??= { spawns: 0, requests: 0, input_tokens: 0, output_tokens: 0, cache_read: 0, cache_creation: 0, cache_creation_1h: 0 }
    if (!af.spawned) { r.spawns++; af.spawned = true }
    r.requests++
    r.input_tokens += u.input_tokens ?? 0
    r.output_tokens += u.output_tokens ?? 0
    r.cache_read += u.cache_read_input_tokens ?? 0
    r.cache_creation += total
    r.cache_creation_1h += Math.min(u.cache_creation?.ephemeral_1h_input_tokens ?? 0, total)
  }

  /** Rows that changed since the last send, grouped per session. Call markSent() once they are posted. */
  changed(): FactsPayload[] {
    const out: FactsPayload[] = []
    this.next = {}
    for (const sid of this.dirtySids) {
      const s = this.sessions[sid]
      const p: FactsPayload = { session_id: sid, days: [], agents: [], tools: [] }
      const next: Record<string, string> = {}
      const diff = (key: string, v: unknown) => {
        const j = JSON.stringify(v)
        if (s.sent[key] === j) return false
        next[key] = j
        return true
      }
      if (s.title && diff('title', s.title)) p.title = s.title
      for (const [date, secs] of activeByDay(s.iv)) {
        const active_s = Math.round(secs)
        if (diff(`d|${date}`, active_s)) p.days.push({ date, active_s })
      }
      for (const [k, v] of Object.entries(s.agents)) {
        const [date, agent_type, ...m] = k.split('|')
        if (diff(`a|${k}`, v)) p.agents.push({ date, agent_type, model: m.join('|'), ...v })
      }
      for (const [k, v] of Object.entries(s.tools)) {
        const [date, kind, ...nm] = k.split('|')
        if (diff(`t|${k}`, v)) p.tools.push({ date, kind, name: nm.join('|'), ...v })
      }
      this.next[sid] = next
      if (p.title || p.days.length || p.agents.length || p.tools.length) out.push(p)
    }
    return out
  }
  private next: Record<string, Record<string, string>> = {}

  markSent(): void {
    for (const [sid, next] of Object.entries(this.next)) Object.assign(this.sessions[sid].sent, next)
    this.next = {}
  }

  save(): void {
    const cutoff = Date.now() - PRUNE_AFTER_MS
    for (const [sid, s] of Object.entries(this.sessions)) if (s.touched && s.touched < cutoff) delete this.sessions[sid]
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true })
    const tmp = STATE_FILE + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, sessions: this.sessions }))
    fs.renameSync(tmp, STATE_FILE)
  }
}
