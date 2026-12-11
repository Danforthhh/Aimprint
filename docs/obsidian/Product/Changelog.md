# Changelog

## v1.6.0 — 2026-12

### Usage-report parity (sync 1.1.0)

- **New views**: subagent share of cost per day/week/month, active time and cost per session (min/avg/max), cost efficiency, subagent cost by agent type and model, and a skills / MCP / built-in tools context card with a heatmap and readable connector names. Top sessions gain title, dates, agents and subagent cost
- **Session facts** (migration 008): the sync agent keeps per-session state in `~/.claude-tracker/facts.json` and sends only changed rows as absolute values, so re-sends are idempotent
- **Pricing**: 1-hour cache writes are priced at 2× input (all writes were priced at 1.25×); table refreshed from platform.claude.com, adding Fable 5.2, Mythos, Sonnet 5.5, Haiku 5.5, Opus 4/4.1 and Sonnet 4. Cache savings are computed per model
- **Worktrees** count under their parent repo
- **`--backfill`** re-reads all transcripts, rebuilds and reprices the user's rollup. A fresh install's first sync runs as a backfill
- **Upgrade notice** (migration 009): users whose history was only synced by pre-1.1.0 agents see a banner asking them to run `npx @danforthh/aimprint-sync@latest --backfill` once per machine. Install instructions now use `@latest`, because `npx` keeps serving a cached old version otherwise

## v1.5.0 — 2026-09

### D1 free-tier quota fix + pricing refresh

- **`usage_rollup` table** (migration 006): dashboard queries read a pre-aggregated table instead of scanning raw `token_usage` rows. Production had hit the 5M rows-read/day limit (9.67M in 24h, ~12k rows per query); after the change a full day reads under 10k rows
- **Atomic ingest**: each raw insert and its rollup upsert run in the same D1 batch, gated on `changes() > 0`, so sync retries never double count
- **Dropped 9 unused `token_usage` indexes** (migration 007): D1 bills index entries as rows written; cuts writes per synced record from ~14 to ~5 against the 100k/day limit
- **Pricing**: added Claude Fable 5.1, Opus 5.5, Opus 5, Sonnet 5; date-suffixed and `[1m]` model ids now normalize before lookup. Rows for those models had been priced at Sonnet default rates; `npm run reprice` recomputed rollup costs (+$2.3k on the total)
- **Errors say why**: Worker returns `{error, code, ref}`; D1 quota exhaustion is a 503 with a plain message, other failures a 500 with a log ref. Frontend banner shows the message
- **Sync**: session metadata sent once per run instead of once per 100-record batch, which had multiplied `tool_summary` agent-call counts (historic values remain inflated until a full re-sync)

## v1.4.1 — 2026-06

### Assessment follow-up fixes

- **Previous-period comparison corrected**: `totalsPrev` now covers the actual prior window `[now-2N, now-N)` instead of the combined current+prior window `[now-2N, now)` — the "vs. last period" delta cards were systematically understating changes
- **Ingest date/timestamp validation**: records with a `date` field that isn't `YYYY-MM-DD` or a `timestamp` that isn't ISO 8601 are now rejected, preventing arbitrary strings from polluting `GROUP BY date` queries
- **ISO timestamp regex corrected**: `+-` in the character class was treated as an ASCII range (covering `,`), not two literal characters — fixed to `[\d:.Z+\-]`
- **Auth-listener `fetchFilters` result used**: the `fetchFilters()` call on login now pre-populates `filtersData` instead of discarding the result; `loadData`'s subsequent call becomes a refresh rather than the initial load

## v1.4.0 — 2026-06

### Security audit #2 + bug fixes

**Bug fixes:**
- **Worker bare 500 with no CORS headers**: unhandled exceptions in route handlers caused Cloudflare to return its own error response with zero custom headers, making the browser report a CORS error instead of the real problem. Added top-level try/catch to the fetch handler — all errors now return CORS-compliant JSON `{"error":"..."}`.
- **`queryAgentCalls` SQL scope bug**: outer SELECT referenced `sm.tool_summary` but `sm` is only defined in the inner subquery. Fixed to reference the column as `tool_summary` (the name the subquery exposes).

**Security hardening (audit #2):**
- **HSTS**: added `Strict-Transport-Security: max-age=31536000` to all Worker responses (`includeSubDomains` omitted — shared `*.workers.dev` namespace)
- **Permissions-Policy**: added `camera=(), microphone=(), geolocation=()` to all Worker responses
- **CSP connect-src narrowed**: replaced wildcard `*.googleapis.com` and `*.workers.dev` with exact endpoints (`identitytoolkit.googleapis.com`, `securetoken.googleapis.com`, `firebaseappcheck.googleapis.com`, `firebaseinstallations.googleapis.com`, `aimprint.vin-bories.workers.dev`); removed unused `*.cloudfunctions.net` and `wss://*.firebaseio.com`
- **Sync token label sanitization**: labels validated against printable ASCII allowlist; `<`, `>`, `&` rejected server-side to prevent stored XSS
- **CSV export hardened**: row cap lowered to 2,000; `days=0` (all-time) no longer accepted — prevents Worker timeout on large datasets
- **Build-time env assertions**: `vite.config.ts` now throws if required env vars (`VITE_WORKER_URL`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`) are missing in production builds
- **App Check warning**: explicit `console.error` if `VITE_RECAPTCHA_SITE_KEY` is missing in a production build instead of silently skipping
- **`queryByDimension` allowlist**: replaced `Object.values().includes()` check with `hasOwnProperty` to prevent prototype pollution bypassing the column allowlist
- **Password minimum**: new registrations require 8 characters (up from Firebase's default 6); login is not affected

## v1.3.0 — 2026-06

### npx install + security hardening

**npx @danforthh/aimprint-sync** — no more git clone needed to set up a new machine:
- Published as standalone npm package `@danforthh/aimprint-sync`
- Config lives in `~/.aimprint` (falls back to `sync/.env` for existing users)
- Setup: create `~/.aimprint`, run `npx @danforthh/aimprint-sync`
- Auto-sync hook: `Stop` event, command `npx @danforthh/aimprint-sync`

**Security fixes** (full audit performed):
- **Account deletion order fixed (critical)**: D1 data and sync tokens are now deleted first while the JWT is valid, then Firebase account second — prevents orphaned sync tokens that could continue posting after deletion
- **Sync token delete: minimum prefix length**: 8–64 chars enforced, preventing ambiguous 1-char prefix matches
- **Ingest `first_message`/`tool_summary` bounded**: capped at 500/1000 chars at the worker; `tool_summary` validated as JSON before storage
- **Per-user token limit**: max 20 sync tokens per account
- **Env parser whitelist**: `~/.aimprint` parser now only accepts `WORKER_URL` and `SYNC_TOKEN` keys — prevents `NODE_OPTIONS` injection
- **Symlink traversal guard**: JSONL scan resolves real paths and rejects files outside `~/.claude/projects/`
- **SQL column runtime allowlist**: `queryDistinct` now asserts column name at runtime (defence-in-depth over TypeScript types)
- **CSV `Cache-Control: no-store`**: prevents proxy/browser caching of personal usage exports

## v1.2.0 — 2026-06

### Password reset + repo URL fix
- **Password reset**: "Forgot password?" link on the login screen sends a Firebase password reset email. Firebase silently succeeds for unknown emails (prevents enumeration). Shows a confirmation banner on success.
- **Repo URL fix**: setup instructions in `OnboardingPage` and `SettingsModal` were pointing to `vin-bories/Aimprint` — corrected to `Danforthhh/Aimprint`.

## v1.1.0 — 2026-04

### Multi-machine onboarding + sub-agent counter
- **Setup instructions on token generation**: generating a new sync token in Settings now shows the full setup guide (git clone, pre-filled `sync/.env`, `npm run sync`) directly in the modal — no need to re-read the docs when adding a new machine.
- **Sub-agent calls counter**: replaced the empty "No ticket data yet" box with a live counter of Agent tool calls, pulled from `tool_summary` in D1. Shows total calls and number of sessions that used sub-agents.
- **Automated deploy pipeline**: TypeScript check now also triggers on `git push`; PostToolUse hook auto-updates Changelog + Setup docs after every commit or deploy; hook patterns extended to cover `npm run worker:deploy`.

## v1.0.0 — 2026-04

### Initial release
- JSONL sync agent with cursor-based incremental sync across multiple machines
- Cloudflare Worker + D1 backend (free tier)
- Firebase Auth (email/password, multi-user)
- Session classification into 8 categories (local heuristics, no API cost)
- React dashboard with:
  - Daily token chart with period-over-period comparison
  - Category breakdown (pie chart)
  - Sub-agent vs direct usage breakdown
  - Breakdowns by project, model, machine, ticket
  - Session table with manual re-categorization
  - Filters: period, project, model, machine, category, ticket
  - CSV export
- Sync tokens for multi-machine, multi-user sync
- Onboarding tutorial in-app
- Frontend deployed on GitHub Pages via `npm run deploy`
- Pre-deploy code review hook (`.claude/settings.json`)
- Auto-sync hook on Claude Code SessionStart

### Security hardening (post-launch)
- Fixed Firebase JWT verification (JWK endpoint instead of broken X.509 path)
- Restricted CORS to known origins (GitHub Pages + localhost)
- Added input bounds on all query parameters
- Added record sanitization on `/ingest`
- Fixed session batch/sessionMeta alignment bug in sync agent
- Added retry with exponential backoff to sync agent
- Fixed session merge: backfills model/cwd/gitBranch/entrypoint across files

### Per-request classification + quality pass
- **Per-request category classification**: each assistant turn now classified individually based on the tools called in that turn (`classifyRequest` in `sync/classifier.ts`). Strong signals (Edit/Write, OPS bash, TodoWrite) produce a category; weak signals (read-only, conversation) store `''` and resolve at query time via `COALESCE(NULLIF(request_category,''), session_category, 'other')`. Fixes ~53% `code_process` inflation caused by one deploy command tagging an entire coding session.
- **D1 migration 002**: added `request_category TEXT DEFAULT ''` column + index on `token_usage`
- **Account deletion**: full stack delete — Firebase `deleteUser()` first (fails fast on re-auth), then D1 batch delete across all four tables. Accessible from Settings → Danger zone with two-step confirmation.
- **Critical bug fix**: `queryDailyUsage` had `${join}` referencing an undefined variable — `ReferenceError` at runtime, breaking the daily chart and totals for all users.
- **Worker type-checking**: added `worker/` to root `tsconfig.json` project references so `tsc -b` now covers all code (was previously unchecked, allowing the join bug to ship).
- **Filter consistency**: category breakdown and subagent charts now respect project/model/machine/ticket filters (previously only respected `days`).
- **Tooltip dark theme**: added `itemStyle` and `labelStyle` to all Recharts `<Tooltip>` components — was showing black text on dark background.
- **CategoryBadge**: click-outside closes the dropdown; API failures show a 3-second inline error tooltip.
- **`src/utils/format.ts`**: extracted `fmtTokens` / `fmtCost` from 6 copy-pasted definitions into a shared utility.
- **Auth hardening**: Firebase JWT now validates all 6 required claims (`exp`, `iat`, `auth_time`, `aud`, `iss`, `sub`).
- **Input sanitization**: `request_id` length cap (128), `request_category` type-checked before enum lookup, `rawSessions` capped at 1000, `Content-Type` header only sent when request has a body.
