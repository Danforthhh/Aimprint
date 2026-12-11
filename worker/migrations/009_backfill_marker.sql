-- When a user's history was last re-read in full (`sync --backfill`, or the first sync of a fresh install).
-- NULL = data synced only by pre-1.1.0 agents: the dashboard asks them to run the backfill once.
ALTER TABLE users ADD COLUMN backfilled_at TEXT;

-- Users who already ran a 1.1.0 backfill before this column existed: the only way they got session facts.
UPDATE users SET backfilled_at = datetime('now') WHERE user_id IN (SELECT DISTINCT user_id FROM session_day);
