-- Dedupe Stripe fulfillment across the direct webhook and the platform relay:
-- a business effect (grant, refund, cancel, renewal) may arrive under two
-- different Stripe event ids. business_key carries the effect identity; a
-- second event id for the same effect no-ops on the unique index. SQLite
-- treats NULL as distinct, so events without a business key (unhandled or
-- unknown types) keep event-id-only dedupe and stay insertable.
ALTER TABLE shipsite_relay_events ADD COLUMN business_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS shipsite_relay_events_business_key
  ON shipsite_relay_events (business_key);
