export type Category =
  | 'code_writing'
  | 'code_process'
  | 'quality'
  | 'deep_analysis'
  | 'refinement'
  | 'planning'
  | 'document_writing'
  | 'random'
  | 'other'

export const ALL_CATEGORIES: Category[] = [
  'code_writing', 'code_process', 'quality', 'deep_analysis',
  'refinement', 'planning', 'document_writing', 'random', 'other',
]

export const CATEGORY_LABELS: Record<Category, string> = {
  code_writing:  'Code writing',
  code_process:  'Code process',
  quality:       'Quality',
  deep_analysis: 'Deep analysis',
  refinement:    'Refinement',
  planning:         'Planning',
  document_writing: 'Document writing',
  random:           'Random',
  other:         'Other',
}

export const CATEGORY_DESCRIPTIONS: Record<Category, { summary: string; examples: string }> = {
  code_writing:  { summary: 'Implementing features, writing new code',           examples: 'e.g. adding a new endpoint, building a component, writing a migration' },
  code_process:  { summary: 'CI/CD, deployments, Docker, builds, ops',           examples: 'e.g. wrangler deploy, docker build, npm run build, git push to prod' },
  quality:       { summary: 'Tests, linting, code review, security',             examples: 'e.g. writing Jest tests, fixing ESLint errors, reviewing a PR' },
  deep_analysis: { summary: 'Codebase exploration, architecture review',         examples: 'e.g. reading many files, understanding a codebase, architecture planning' },
  refinement:    { summary: 'Refactoring, simplifying, cleaning up',             examples: 'e.g. extracting functions, renaming variables, removing dead code' },
  planning:         { summary: 'PRDs, tickets, strategy, roadmaps',                 examples: 'e.g. writing a spec, creating ClickUp tickets, drafting a roadmap' },
  document_writing: { summary: 'Generating documents, presentations, spreadsheets', examples: 'e.g. creating a .pptx, generating a Word report, building an Excel file' },
  random:           { summary: 'Quick questions, short sessions (< 3 min)',         examples: 'e.g. "how does X work?", one-off lookups, quick fixes' },
  other:         { summary: 'Doesn\'t fit a clear pattern',                      examples: 'Mixed or unclear work type' },
}

export const CATEGORY_COLORS: Record<Category, string> = {
  code_writing:  '#3b82f6',  // blue-500
  code_process:  '#f97316',  // orange-500
  quality:       '#22c55e',  // green-500
  deep_analysis: '#a855f7',  // purple-500
  refinement:    '#14b8a6',  // teal-500
  planning:         '#eab308',  // yellow-500
  document_writing: '#ec4899',  // pink-500
  random:           '#6b7280',  // gray-500
  other:            '#a8a29e',  // stone-400 (warm neutral, distinct from random's cool gray)
}

// ── API types ──────────────────────────────────────────────────────────────────

export interface DayUsage {
  date: string
  input: number
  output: number
  cache_read: number
  cache_creation: number
  cost_usd: number
}

export interface Totals {
  input: number
  output: number
  cache_read: number
  cache_creation: number
  cost_usd: number
  requests: number
  sessions: number
}

export interface CategoryItem {
  category: Category
  sessions: number   // number of distinct sessions (legacy, still returned by some queries)
  requests?: number  // number of individual requests (per-request classification)
  tokens: number
  cost_usd: number
}

export interface DimItem {
  label: string
  sessions: number
  tokens: number
  cost_usd: number
}

export interface SubagentItem {
  is_sidechain: number
  sessions: number
  tokens: number
  cost_usd: number
}

export interface Session {
  session_id: string
  machine: string
  project: string
  model: string
  git_branch?: string
  ticket?: string
  date: string
  category: Category
  category_source: 'auto' | 'manual'
  tokens: number
  cost_usd: number
  // Optional: absent until the Worker serving /api/sessions is updated
  title?: string | null
  first_date?: string
  last_date?: string
  agents?: number
  sub_cost_usd?: number
}

export interface ModelPrice {
  input: number
  output: number
  cacheRead: number
  cacheCreation: number    // 5-minute-TTL cache write
  cacheCreation1h: number
}

export interface FiltersData {
  projects: string[]
  models: string[]
  machines: string[]
  tickets: string[]
  pricing?: Record<string, ModelPrice>   // $/MTok
  unpriced_models?: string[]             // costed at Sonnet 4.6 rates
  needs_backfill?: boolean               // history only synced by pre-1.1.0 agents
}

// ── Trends / subagents / context ───────────────────────────────────────────────

export type Period = 'day' | 'week' | 'month'

export interface TrendPoint {
  period: string            // 'YYYY-MM-DD' | 'YYYY-Www' | 'YYYY-MM'
  cost_usd: number
  requests: number
  output: number
  cache_read_cost_usd: number
  sub_cost_usd: number
  spawns: number
  sessions: number          // sessions with >= 5 min activity
  brief: number             // sessions with < 5 min activity
  active_s: [number, number, number] | null      // min, avg, max active seconds
  session_cost: [number, number, number] | null  // min, avg, max $ per session
}

export interface SubagentsData {
  total: { spawns: number; requests: number; output: number; cost_usd: number }
  by_type:  { agent_type: string; spawns: number; requests: number; output: number; cost_usd: number }[]
  by_model: { model: string; requests: number; cost_usd: number }[]
}

export interface ContextData {
  skills:      { name: string; uses: number; typed: number; tokens: number }[]
  mcp_servers: { server: string; uses: number; tokens: number }[]
  mcp_tools:   { server: string; tool: string; uses: number; tokens: number }[]
  tools:       { name: string; uses: number; tokens: number }[]
  heatmap:     { period: string; kind: 'skill' | 'mcp'; name: string; uses: number; tokens: number }[]
  largest:     { date: string; kind: 'skill' | 'mcp' | 'tool'; name: string; tokens: number; session_id: string }[]
}

export interface CategoryTrendPoint {
  week: string
  [category: string]: number | string  // category keys map to token counts
}

// ── Dashboard filter state ─────────────────────────────────────────────────────

export interface FilterState {
  days: number
  project: string
  model: string
  machine: string
  category: string
  ticket: string
}

export const DEFAULT_FILTERS: FilterState = {
  days: 30,
  project: 'all',
  model: 'all',
  machine: 'all',
  category: 'all',
  ticket: 'all',
}
