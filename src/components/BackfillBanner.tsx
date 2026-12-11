import { useState } from 'react'

const CMD = 'npx @danforthh/aimprint-sync@latest --backfill'
const HIDE_KEY = 'aimprint.backfillBannerHidden'

/** Shown to users whose history was only synced by pre-1.1.0 agents (/api/filters `needs_backfill`). */
export default function BackfillBanner() {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === '1')
  const [copied, setCopied] = useState(false)
  if (hidden) return null

  return (
    <div className="bg-amber-900/20 border border-amber-700/60 rounded-xl px-4 py-3 text-sm text-amber-200 flex flex-wrap items-center gap-3">
      <div className="flex-1 min-w-64">
        <p className="font-medium">Update your sync agent and load your history once</p>
        <p className="text-amber-200/70 text-xs mt-0.5">
          New views (session length, subagents, skills &amp; MCP) and corrected cache pricing need sync 1.1.0.
          Run this once on each machine, then use <code>@latest</code> in your Stop hook command.
        </p>
      </div>
      <code className="bg-gray-900 rounded px-2 py-1 text-xs text-gray-200">{CMD}</code>
      <button
        onClick={() => navigator.clipboard.writeText(CMD).then(() => setCopied(true))}
        className="text-xs px-2 py-1 rounded bg-amber-700/40 hover:bg-amber-700/60">
        {copied ? 'Copied' : 'Copy'}
      </button>
      <button
        onClick={() => { localStorage.setItem(HIDE_KEY, '1'); setHidden(true) }}
        className="text-xs text-amber-200/60 hover:text-amber-100" aria-label="Hide this message">
        Hide
      </button>
    </div>
  )
}
