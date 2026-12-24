// The site's events: POST /api/_site/events (see backend/api.mjs, which calls
// recordEvent). One row per event the browser reports — an additive table only;
// no cleanup runs here (a 90-day cleanup needs the owner's explicit ask, never a
// side effect of an insert). Every event the plan names goes through this one
// helper, and only when it happens.
/** The plan's event names, each reported only when it happens. */
const EVENTS = new Set([
  // The funnel's visit step has no "visit" event: the kit counts that step
  // from page_view entrances (owner-accounts.md §Events), so accepting a
  // separate "visit" name here would let a stray caller double-count it.
  "task_start",
  "task_complete",
  "export",
  "target_gap",
  "suggestion_restore",
  "cta_click",
  "checkout_started",
  "purchase",
  "page_view",
]);

const NAME = /^[a-z][a-z0-9_]{1,39}$/;
/** "evt_" + 16 hex. */
const eventId = () => "evt_" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

/** db: the Worker's D1 binding (env.DB). Accepts an event name, its props and an optional visit id; returns its id, or "" when the event is not one of the plan's. */
export async function recordEvent(db, input) {
  const name = typeof input?.name === "string" ? input.name : "";
  if (!EVENTS.has(name) || !NAME.test(name)) return "";
  const id = eventId();
  if (!db) return id;
  // Older callers pass untyped records: keep JSON-safe scalars only, and never
  // a caller-provided version marker (the Worker stamps the one it serves).
  const props = {};
  for (const [field, value] of Object.entries(input.props ?? {})) {
    if (field === "__proto__" || field === "site_version_id") continue;
    if (typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) props[field] = value;
  }
  try {
    await db.prepare(
      "INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
    ).bind(
      id,
      name,
      typeof input.path === "string" && input.path.length <= 512 ? input.path : "/",
      JSON.stringify(props),
      typeof input.occurredAt === "string" ? input.occurredAt : new Date().toISOString(),
      typeof input.sid === "string" && input.sid.length <= 64 ? input.sid : null
    ).run();
  } catch {
    // A missing table or a failed write must never fail the page's request.
  }
  return id;
}
