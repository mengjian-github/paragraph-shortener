-- Additive: the site's measurement table (shipsite_events) and its lookup
-- indexes. No deletion, no trigger; a separate 90-day cleanup needs the
-- owner's explicit authorization and never runs from an insert.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  path       TEXT NOT NULL DEFAULT '/',
  props      TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL,
  sid        TEXT
);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_occurred_at ON shipsite_events (occurred_at);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_name ON shipsite_events (name);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_sid ON shipsite_events (sid);
