// Sanity checks for sync/facts.ts and worker/report.ts. Run: npm run check:facts
import assert from 'node:assert/strict'
import factsMod from '../sync/facts.ts'   // sync/ is CommonJS: named ESM imports miss the class export
const { addStamp, activeByDay, Facts, projectName } = factsMod
import { periodKey, buildTrends, buildContext } from '../worker/report.ts'

const T = (s: string) => new Date(s).getTime()

// ── activity intervals: 15-min idle gap, merge, UTC midnight split
const iv: [number, number][] = []
for (const t of ['2026-12-01T10:00:00Z', '2026-12-01T10:10:00Z', '2026-12-01T11:00:00Z', '2026-12-01T10:20:00Z']) addStamp(iv, T(t))
assert.equal(iv.length, 2)                                   // 10:00–10:20 and 11:00 (40 min gap)
addStamp(iv, T('2026-12-01T10:35:00Z'))                      // bridges 10:20 → 10:35 → 11:00? 25 min gap stays
assert.equal(iv.length, 2)
addStamp(iv, T('2026-12-01T10:48:00Z'))                      // now every gap ≤ 15 min → one interval
assert.deepEqual(iv, [[T('2026-12-01T10:00:00Z'), T('2026-12-01T11:00:00Z')]])
assert.equal(activeByDay(iv).get('2026-12-01'), 3600)
const night: [number, number][] = [[T('2026-12-01T23:50:00Z'), T('2026-12-02T00:20:00Z')]]
assert.deepEqual([...activeByDay(night)], [['2026-12-01', 600], ['2026-12-02', 1200]])

// ── worktree project attribution
assert.equal(projectName('C:\\Code\\Aimprint\\.claude\\worktrees\\feat-x'), 'Aimprint')
assert.equal(projectName('/home/u/repo/.claude/worktrees/a/b'), 'repo')
assert.equal(projectName('C:\\Code\\Aimprint'), 'Aimprint')

// ── skill / MCP / tool / subagent parsing
const f = new Facts(true)
const sid = 's1', ts = '2026-12-01T10:00:00Z'
f.ingest({ type: 'custom-title', sessionId: sid, customTitle: 'My title' }, 'main', false)
f.ingest({ type: 'ai-title', sessionId: sid, aiTitle: 'ignored' }, 'main', false)
f.ingest({ type: 'assistant', sessionId: sid, timestamp: ts, message: { content: [
  { type: 'tool_use', id: 'sk1', name: 'Skill' },
  { type: 'tool_use', id: 'm1', name: 'mcp__slack__slack_read_channel' },
  { type: 'tool_use', id: 'r1', name: 'Read' },
] } }, 'main', false)
f.ingest({ type: 'user', sessionId: sid, timestamp: ts, message: { content: [
  { type: 'tool_result', tool_use_id: 'm1', content: [{ type: 'text', text: 'x'.repeat(400) }] },
  { type: 'tool_result', tool_use_id: 'r1', content: 'y'.repeat(80) },
] } }, 'main', false)
const skillText = 'Base directory for this skill: C:\\skills\\pdf\n\nbody'
f.ingest({ type: 'user', sessionId: sid, timestamp: ts, isMeta: true, sourceToolUseID: 'sk1', message: { content: [{ type: 'text', text: skillText }] } }, 'main', false)
f.ingest({ type: 'user', sessionId: sid, timestamp: ts, isMeta: true, sourceToolUseID: 'typed', message: { content: skillText } }, 'main', false)
const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 50, cache_creation: { ephemeral_1h_input_tokens: 40 } }
for (const rid of ['q1', 'q1', 'q2']) // q1 streamed twice: counted once
  f.ingest({ type: 'assistant', sessionId: sid, timestamp: ts, requestId: rid, attributionAgent: 'Explore', message: { id: rid, model: 'claude-haiku-5-5', usage } }, 'sub/agent-a.jsonl', true)

const [p] = f.changed()
assert.equal(p.title, 'My title')
const tool = (k: string, n: string) => p.tools.find(t => t.kind === k && t.name === n)!
assert.deepEqual(tool('mcp', 'slack/slack_read_channel'), { date: '2026-12-01', kind: 'mcp', name: 'slack/slack_read_channel', uses: 1, chars: 400, typed: 0, max_chars: 400 })
assert.equal(tool('tool', 'Read').chars, 80)
assert.equal(tool('skill', 'pdf').uses, 2)
assert.equal(tool('skill', 'pdf').typed, 1)                 // one via Skill tool, one typed /pdf
assert.equal(p.tools.some(t => t.name === 'Skill'), false)
assert.deepEqual(p.agents, [{ date: '2026-12-01', agent_type: 'Explore', model: 'claude-haiku-5-5', spawns: 1, requests: 2,
  input_tokens: 20, output_tokens: 10, cache_read: 200, cache_creation: 100, cache_creation_1h: 80 }])
f.markSent()
assert.equal(f.changed().length, 0)                          // nothing changed → nothing resent

// ── report aggregations
assert.equal(periodKey('2026-12-31', 'week'), '2026-W53')
assert.equal(periodKey('2027-01-01', 'week'), '2026-W53')   // Friday belongs to the previous ISO year's week
assert.equal(periodKey('2026-01-01', 'week'), '2026-W01')
assert.equal(periodKey('2026-12-11', 'month'), '2026-12')
const [pt] = buildTrends(
  [{ date: '2026-12-01', session_id: 'a', model: 'claude-opus-5-5', is_sidechain: 0, requests: 2, output: 100, cache_read: 1e6, cost_usd: 3 },
   { date: '2026-12-01', session_id: 'a', model: 'claude-opus-5-5', is_sidechain: 1, requests: 1, output: 50, cache_read: 0, cost_usd: 1 },
   { date: '2026-12-01', session_id: 'b', model: 'claude-opus-5-5', is_sidechain: 0, requests: 1, output: 10, cache_read: 0, cost_usd: 0.1 }],
  [{ session_id: 'a', date: '2026-12-01', active_s: 1800 }, { session_id: 'b', date: '2026-12-01', active_s: 60 }],
  [{ date: '2026-12-01', agent_type: 'Explore', model: 'm', spawns: 2, requests: 1, output: 50, cost_usd: 1 }], 'day')
assert.equal(pt.sessions, 1); assert.equal(pt.brief, 1)
assert.deepEqual(pt.active_s, [1800, 1800, 1800]); assert.deepEqual(pt.session_cost, [4, 4, 4])
assert.equal(pt.sub_cost_usd, 1); assert.equal(pt.spawns, 2)
assert.ok(Math.abs(pt.cache_read_cost_usd - 0.2) < 1e-9)
const ctx = buildContext([{ date: '2026-12-01', kind: 'mcp', name: 'slack/read', uses: 2, chars: 800, typed: 0 }], [], 'day')
assert.deepEqual(ctx.mcp_tools, [{ server: 'slack', tool: 'read', uses: 2, tokens: 200 }])
assert.deepEqual(ctx.heatmap, [{ period: '2026-12-01', kind: 'mcp', name: 'slack', uses: 2, tokens: 200 }])

console.log('facts checks passed')
