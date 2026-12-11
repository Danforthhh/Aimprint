-- Usage-report parity (Tom's usage_report.py): 1h cache-write split, session titles, and per-session-day facts
-- for activity, subagent types, and skill/MCP/tool context. Facts are sent by the sync agent as ABSOLUTE values
-- per row and upserted (overwrite), so re-sends and retries are idempotent.

-- Part of cache_creation written at the 1-hour TTL (2x input instead of 1.25x).
-- token_usage: NULL = synced before the split was captured (cost assumed all-5m).
ALTER TABLE token_usage  ADD COLUMN cache_creation_1h INTEGER;
ALTER TABLE usage_rollup ADD COLUMN cache_creation_1h INTEGER NOT NULL DEFAULT 0;

ALTER TABLE session_meta ADD COLUMN title TEXT;

-- Active seconds per session per UTC day: sum of gaps between records (main + subagent files), gaps > 15 min skipped.
CREATE TABLE IF NOT EXISTS session_day (
  user_id    TEXT NOT NULL,
  session_id TEXT NOT NULL,
  date       TEXT NOT NULL,
  active_s   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, session_id, date)
);
CREATE INDEX IF NOT EXISTS idx_sd_user_date ON session_day(user_id, date);

-- Subagent spend by agent type (attributionAgent) and model. spawns counts agent transcripts on their first day.
CREATE TABLE IF NOT EXISTS agent_day (
  user_id           TEXT NOT NULL,
  session_id        TEXT NOT NULL,
  date              TEXT NOT NULL,
  agent_type        TEXT NOT NULL,
  model             TEXT NOT NULL,
  spawns            INTEGER NOT NULL DEFAULT 0,
  requests          INTEGER NOT NULL DEFAULT 0,
  input_tokens      INTEGER NOT NULL DEFAULT 0,
  output_tokens     INTEGER NOT NULL DEFAULT 0,
  cache_read        INTEGER NOT NULL DEFAULT 0,
  cache_creation    INTEGER NOT NULL DEFAULT 0,
  cache_creation_1h INTEGER NOT NULL DEFAULT 0,
  cost_usd          REAL    NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, session_id, date, agent_type, model)
);
CREATE INDEX IF NOT EXISTS idx_ad_user_date ON agent_day(user_id, date);

-- Skill loads, MCP calls and built-in tool calls with the size of what they injected into context.
-- kind: 'skill' (name = skill), 'mcp' (name = server/tool), 'tool' (name = tool). chars = result/instructions size.
CREATE TABLE IF NOT EXISTS tool_day (
  user_id    TEXT NOT NULL,
  session_id TEXT NOT NULL,
  date       TEXT NOT NULL,
  kind       TEXT NOT NULL,
  name       TEXT NOT NULL,
  uses       INTEGER NOT NULL DEFAULT 0,
  chars      INTEGER NOT NULL DEFAULT 0,
  typed      INTEGER NOT NULL DEFAULT 0,
  max_chars  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, session_id, date, kind, name)
);
CREATE INDEX IF NOT EXISTS idx_td_user_date ON tool_day(user_id, date);
