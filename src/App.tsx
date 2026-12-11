import { useState, useEffect, useCallback, useRef } from 'react'
import { onAuthStateChanged, signOut, type User } from 'firebase/auth'
import { auth } from './services/firebase'
import {
  fetchUsage, fetchCategories, fetchSidechain,
  fetchBreakdown, fetchSessions, fetchFilters, downloadCsv,
  fetchCategoryTrend, fetchAdminUsers, fetchTrends, fetchSubagents, fetchContext,
} from './services/api'
import type {
  FilterState, FiltersData, DayUsage, Totals,
  CategoryItem, DimItem, SubagentItem, Session, Category, Period, TrendPoint, SubagentsData, ContextData,
} from './types'
import { DEFAULT_FILTERS } from './types'

import CategoryTrendChart   from './components/CategoryTrendChart'
import PricingReferenceCard from './components/PricingReferenceCard'
import AuthScreen    from './components/AuthScreen'
import LandingPage   from './components/LandingPage'
import OnboardingPage from './components/OnboardingPage'
import SettingsModal  from './components/SettingsModal'
import Filters        from './components/Filters'
import SummaryCards   from './components/SummaryCards'
import DailyChart     from './components/DailyChart'
import CategoryChart  from './components/CategoryChart'
import SubagentChart  from './components/SubagentChart'
import DimChart          from './components/DimChart'
import AgentCallsCard      from './components/AgentCallsCard'
import CostSimulatorCard  from './components/CostSimulatorCard'
import TopSessionsCard    from './components/TopSessionsCard'
import SessionTable       from './components/SessionTable'
import SubagentShareChart from './components/SubagentShareChart'
import BackfillBanner     from './components/BackfillBanner'
import SessionSpreadChart from './components/SessionSpreadChart'
import EfficiencyCharts   from './components/EfficiencyCharts'
import SubagentTypesCard  from './components/SubagentTypesCard'
import ContextCard        from './components/ContextCard'

const EMPTY_TOTALS: Totals = { input: 0, output: 0, cache_read: 0, cache_creation: 0, cost_usd: 0, requests: 0, sessions: 0 }
const ADMIN_EMAIL = import.meta.env.VITE_ADMIN_EMAIL as string | undefined

interface AdminUser { user_id: string; email: string }

export default function App() {
  const [user, setUser]         = useState<User | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [onboarding, setOnboarding]   = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showAuth, setShowAuth] = useState(false)

  // Admin
  const [adminUsers,  setAdminUsers]  = useState<AdminUser[]>([])
  const [viewAsUser,  setViewAsUser]  = useState<AdminUser | null>(null)

  // Filter state
  const [filters, setFilters]         = useState<FilterState>(DEFAULT_FILTERS)
  const [filtersData, setFiltersData] = useState<FiltersData>({ projects: [], models: [], machines: [], tickets: [], pricing: {}, unpriced_models: [] })
  const [periodPick, setPeriodPick] = useState<Period | null>(null)  // trend granularity; null = derive from days
  const period: Period = periodPick ?? (filters.days > 0 && filters.days <= 30 ? 'day' : 'week')

  // Data
  const [daily,           setDaily]          = useState<DayUsage[]>([])
  const [categoryTrend,   setCategoryTrend]  = useState<{ week: string; category: string; tokens: number; cost_usd: number }[]>([])
  const [totals,     setTotals]     = useState<Totals>(EMPTY_TOTALS)
  const [totalsPrev, setTotalsPrev] = useState<Totals>(EMPTY_TOTALS)
  const [categories, setCategories] = useState<CategoryItem[]>([])
  const [sidechain,  setSidechain]  = useState<SubagentItem[]>([])
  const [projectDim, setProjectDim] = useState<DimItem[]>([])
  const [modelDim,   setModelDim]   = useState<DimItem[]>([])
  const [machineDim,          setMachineDim]          = useState<DimItem[]>([])
  const [agentCalls,          setAgentCalls]          = useState(0)
  const [sessionsWithAgents,  setSessWithAgents]      = useState(0)
  const [dailyAgentCalls,     setDailyAgentCalls]     = useState<{ date: string; agent_calls: number }[]>([])
  const [sessions,            setSessions]            = useState<Session[]>([])
  const [topSessions,         setTopSessions]         = useState<Session[]>([])
  const [trends,      setTrends]      = useState<TrendPoint[]>([])
  const [cacheSavings, setCacheSavings] = useState(0)
  const [subagents,   setSubagents]   = useState<SubagentsData | null>(null)
  const [contextData, setContextData] = useState<ContextData | null>(null)
  const [loading,    setLoading]    = useState(false)
  const [error,      setError]      = useState('')

  // Auth listener
  useEffect(() => {
    return onAuthStateChanged(auth, u => {
      setUser(u)
      setAuthLoading(false)
      if (u) {
        // Check if first time (no machines yet → show onboarding).
        // Also pre-populate filtersData so loadData's call is a refresh, not the first load.
        fetchFilters()
          .then(f => {
            setFiltersData(f)
            if (f.machines.length === 0) setOnboarding(true)
          })
          .catch(err => console.warn('fetchFilters on auth:', err))

        if (u.email === ADMIN_EMAIL) {
          fetchAdminUsers()
            .then(r => setAdminUsers(r.users))
            .catch(err => console.warn('fetchAdminUsers:', err))
        }
      }
    })
  }, [])

  const loadGenRef = useRef(0)

  const loadData = useCallback(async () => {
    if (!user) return
    const gen = ++loadGenRef.current
    setLoading(true)
    setError('')
    const viewAs = viewAsUser?.user_id
    try {
      const [usage, cats, side, proj, mod, mach, sess, top, fdata, trend, subs] = await Promise.all([
        fetchUsage(filters, viewAs),
        fetchCategories(filters, viewAs),
        fetchSidechain(filters, viewAs),
        fetchBreakdown('project', filters.days, viewAs),
        fetchBreakdown('model',   filters.days, viewAs),
        fetchBreakdown('machine', filters.days, viewAs),
        fetchSessions(filters, 50, 0, 'recent', viewAs),
        fetchSessions(filters, 10, 0, 'cost_desc', viewAs),
        fetchFilters(viewAs),
        fetchCategoryTrend(filters, viewAs),
        fetchSubagents(filters, viewAs),
      ])
      if (gen !== loadGenRef.current) return  // filter changed while fetching — discard stale results
      setDaily(usage.daily)
      setCategoryTrend(trend.data)
      setTotals(usage.totals ?? EMPTY_TOTALS)
      setTotalsPrev(usage.totalsPrev ?? EMPTY_TOTALS)
      setCategories(cats.categories)
      setSidechain(side.data)
      setProjectDim(proj.data)
      setModelDim(mod.data)
      setMachineDim(mach.data)
      setAgentCalls(usage.agent_calls ?? 0)
      setSessWithAgents(usage.sessions_with_agents ?? 0)
      setDailyAgentCalls(usage.daily_agent_calls ?? [])
      setSessions(sess.sessions)
      setTopSessions(top.sessions)
      setFiltersData(fdata)
      setSubagents(subs)
      setCacheSavings(usage.cache_savings_usd ?? 0)
    } catch (e) {
      if (gen !== loadGenRef.current) return
      setError(e instanceof Error ? e.message : 'Failed to load data')
    } finally {
      if (gen === loadGenRef.current) setLoading(false)
    }
  }, [user, filters, viewAsUser])

  // Period-driven views load apart, so flipping Day/Week/Month costs 2 requests, not the whole dashboard.
  const trendGenRef = useRef(0)
  const loadTrendData = useCallback(async () => {
    if (!user) return
    const gen = ++trendGenRef.current
    const viewAs = viewAsUser?.user_id
    try {
      const [tr, ctx] = await Promise.all([fetchTrends(filters, period, viewAs), fetchContext(filters, period, viewAs)])
      if (gen !== trendGenRef.current) return
      setTrends(tr.periods)
      setContextData(ctx)
    } catch (e) {
      if (gen === trendGenRef.current) setError(e instanceof Error ? e.message : 'Failed to load trends')
    }
  }, [user, filters, viewAsUser, period])

  useEffect(() => {
    if (user && !onboarding) loadData()
  }, [user, onboarding, loadData])

  useEffect(() => {
    if (user && !onboarding) loadTrendData()
  }, [user, onboarding, loadTrendData])

  function handleCategoryChanged(sessionId: string, category: Category) {
    setSessions(prev => prev.map(s =>
      s.session_id === sessionId ? { ...s, category, category_source: 'manual' } : s
    ))
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) return (
    <>
      <LandingPage onGetStarted={() => setShowAuth(true)} />
      {showAuth && <AuthScreen onClose={() => setShowAuth(false)} />}
    </>
  )
  if (onboarding) return <OnboardingPage onDone={() => { setOnboarding(false); loadData(); loadTrendData() }} />

  return (
    <div className="min-h-screen bg-gray-950">
      {/* Header */}
      <header className="border-b border-gray-800 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <svg width="28" height="28" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
            <rect width="64" height="64" rx="14" fill="#2563eb"/>
            <path d="M 10,40 A 22,22 0 0 1 54,40" fill="none" stroke="white" strokeWidth="3" opacity="0.3" strokeLinecap="round"/>
            <path d="M 10,40 A 22,22 0 0 1 44,20" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"/>
            <line x1="10" y1="40" x2="14" y2="37" stroke="white" strokeWidth="1.5" opacity="0.5"/>
            <line x1="32" y1="18" x2="32" y2="22" stroke="white" strokeWidth="1.5" opacity="0.5"/>
            <line x1="54" y1="40" x2="50" y2="37" stroke="white" strokeWidth="1.5" opacity="0.5"/>
            <line x1="32" y1="40" x2="43" y2="21" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
            <circle cx="32" cy="40" r="7" fill="white" opacity="0.2"/>
            <circle cx="32" cy="40" r="7" fill="none" stroke="white" strokeWidth="2.5"/>
            <circle cx="32" cy="40" r="2.5" fill="white"/>
          </svg>
          <span className="font-bold text-white">Aimprint</span>
          <span className="text-xs text-gray-600 ml-1">Your AI usage footprint</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-500">{user.email}</span>
          <button
            onClick={() => setShowSettings(true)}
            className="text-xs text-gray-400 hover:text-white bg-gray-800 rounded-lg px-3 py-1.5"
          >
            Settings
          </button>
          <button
            onClick={() => signOut(auth)}
            className="text-xs text-gray-400 hover:text-white"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {/* Filters */}
        <Filters
          filters={filters}
          filtersData={filtersData}
          onChange={setFilters}
          onExport={() => downloadCsv(filters, viewAsUser?.user_id).catch(e => setError(e instanceof Error ? e.message : 'CSV export failed'))}
          onRefresh={() => { loadData(); loadTrendData() }}
          loading={loading}
          isAdmin={user?.email === ADMIN_EMAIL}
          adminUsers={adminUsers.filter(u => u.email !== user?.email)}
          viewAsUserId={viewAsUser?.user_id}
          onViewAsChange={setViewAsUser}
        />

        {error && (
          <div className="bg-red-900/20 border border-red-800 rounded-xl px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        {filtersData.needs_backfill && !viewAsUser && <BackfillBanner />}

        {/* Summary */}
        <SummaryCards totals={totals} totalsPrev={totalsPrev} cacheSavingsUsd={cacheSavings} />

        {/* Charts row 1 */}
        <DailyChart data={daily} />
        <CategoryTrendChart data={categoryTrend} />
        <div className="flex items-center justify-between pt-2">
          <h2 className="text-base font-semibold text-white">Trends</h2>
          <div className="flex gap-1">
            {(['day', 'week', 'month'] as const).map(p => (
              <button key={p} onClick={() => setPeriodPick(p)} className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition-colors
                ${period === p ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-400 hover:text-white'}`}>{p}</button>
            ))}
          </div>
        </div>
        <SubagentShareChart data={trends} />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SessionSpreadChart data={trends} kind="time" />
          <SessionSpreadChart data={trends} kind="cost" />
        </div>
        <EfficiencyCharts data={trends} />
        <SubagentTypesCard data={subagents} totalCost={totals.cost_usd ?? 0} />
        <ContextCard data={contextData} />

        {/* Charts row 2 */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <CategoryChart data={categories} />
          <AgentCallsCard agentCalls={agentCalls} sessionsWithAgents={sessionsWithAgents} dailyData={dailyAgentCalls} />
        </div>

        {/* Cost simulator + pricing reference */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <CostSimulatorCard totalCostUsd={totals.cost_usd ?? 0} categories={categories} />
          <PricingReferenceCard pricing={filtersData.pricing ?? {}} unpriced={filtersData.unpriced_models ?? []} />
        </div>

        {/* Charts row 3 */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <DimChart
            title="By project"
            data={projectDim}
            color="#3b82f6"
            subtitle="(basename of working directory)"
          />
          <DimChart title="By model"   data={modelDim}   color="#22c55e" />
          <DimChart title="By machine" data={machineDim} color="#f97316" />
          <SubagentChart data={sidechain} />
        </div>

        {/* Top sessions by cost */}
        <TopSessionsCard sessions={topSessions} />

        {/* Sessions */}
        <SessionTable sessions={sessions} onCategoryChanged={handleCategoryChanged} />
      </main>

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  )
}
