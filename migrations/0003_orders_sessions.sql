-- Additive: entitlements (orders, grants), platform sign-in sessions and the
-- Stripe event receipts shared by /api/pay/webhook and the shipsite relay.
-- shipsite_sessions / shipsite_relay_events are also created at runtime by the
-- platform modules; declaring them here keeps both D1 databases shaped the same.
CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,
  period TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  buyer_email TEXT,
  user_sub TEXT,
  amount_usd REAL,
  currency TEXT NOT NULL DEFAULT 'usd',
  livemode INTEGER NOT NULL DEFAULT 0,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  stripe_payment_intent TEXT,
  stripe_refund_id TEXT,
  granted_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders (buyer_email, status);
CREATE INDEX IF NOT EXISTS idx_orders_sub ON orders (stripe_subscription_id);
CREATE TABLE IF NOT EXISTS grants (
  stripe_session_id TEXT UNIQUE,
  order_id TEXT,
  session_id TEXT,
  tier TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_sub TEXT,
  user_email TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_relay_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at_ms INTEGER NOT NULL
);
