// Paragraph Shortener backend: auth (Google), payments (Stripe), saved phrases,
// batch jobs, export history and the contact form. The Worker routes /api/* here.
// Tier limits come from the pricing contract:
// free: 1 document, no phrase list; Pro: 10 docs, 200 phrases; Studio: 30 docs,
// 1000 phrases, export history kept 90 days.
import { recordEvent } from "./site-events.mjs";
const TIERS = {
  free: { batchLimit: 1, phraseLimit: 0, exportRetentionDays: 0 },
  pro: { batchLimit: 10, phraseLimit: 200, exportRetentionDays: 7 },
  studio: { batchLimit: 30, phraseLimit: 1000, exportRetentionDays: 90 },
};

const SESSION_COOKIE = "ps_session";

function requireDb(env) {
  if (env.DB === undefined) return json({ error: "database_unavailable" }, 503);
  return null;
}

function isBodyError(err) {
  if (!err || typeof err !== "object") return false;
  const e = err;
  return e.name === "BodyError" || (typeof e.code === "string" && e.code.startsWith("error_")) || e.type === "StripeError";
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function id(prefix) {
  return prefix + "_" + crypto.randomUUID().replace(/-/g, "");
}

function planMode(env) {
  return env.SHIPSITE_ENVIRONMENT === "production" ? "live" : "test";
}

function paymentKey(env) {
  return planMode(env) === "live"
    ? env.PAYMENT_SECRET_KEY
    : env.PAYMENT_TEST_SECRET_KEY || env.PAYMENT_SECRET_KEY;
}

function sessionCookie(value, maxAge) {
  const secure = " Secure;";
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=${maxAge}`;
}

async function getSession(request, env) {
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(new RegExp(`${SESSION_COOKIE}=([A-Za-z0-9_\\-]+)`));
  if (env.DB === undefined) return null;
  if (m) {
    const row = await env.DB.prepare(
      "SELECT id, email, tier, period, expires_at FROM sessions WHERE id = ? AND expires_at > ?",
    )
      .bind(m[1], new Date().toISOString())
      .first();
    if (row) return row;
  }
  // Platform sign-in sessions (shipsite_sessions, written by lib/shipsite-auth.mjs)
  // are valid alongside legacy local sessions.
  const shipsite = await getShipsiteSession(request, env).catch(() => null);
  if (shipsite) {
    const { tier } = await buyerTier(env, shipsite.user_email, shipsite.user_sub);
    return {
      id: shipsite.user_sub || shipsite.user_email,
      email: shipsite.user_email,
      tier,
      period: null,
      stripe_customer_id: null,
    };
  }
  return null;
}

const SHIPSITE_SESSION_COOKIE = "shipsite_session";
const SHIPSITE_HINT_COOKIE = "shipsite_session_hint";

function shipsiteSessionCookie(value, maxAge) {
  const secure = " Secure;";
  return `${SHIPSITE_SESSION_COOKIE}=${value}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=${maxAge}`;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Reads the standard shipsite_session cookie: SHA-256 hex of the token is the
// shipsite_sessions.token_hash row written by lib/shipsite-auth.mjs.
async function getShipsiteSession(request, env) {
  if (env.DB === undefined) return null;
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(new RegExp(`${SHIPSITE_SESSION_COOKIE}=([A-Za-z0-9_\\-]+)`));
  if (!m) return null;
  const tokenHash = await sha256Hex(m[1]);
  const row = await env.DB.prepare(
    "SELECT id, user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash = ? AND expires_at > ?",
  )
    .bind(tokenHash, new Date().toISOString())
    .first();
  return row || null;
}

// Entitlement: the buyer's active order decides tier and subscription state.
async function buyerTier(env, email, userSub) {
  if (env.DB === undefined || !(email || userSub)) return { tier: "free", subscription: false };
  const row = await env.DB.prepare(
    "SELECT tier FROM orders WHERE status = 'active' AND (buyer_email = ? OR user_sub = ?) ORDER BY CASE WHEN livemode = 1 THEN 1 ELSE 0 END DESC, granted_at DESC LIMIT 1",
  )
    .bind(email ?? "", userSub ?? "")
    .first()
    .catch(() => null);
  if (!row) return { tier: "free", subscription: false };
  return { tier: row.tier, subscription: true };
}


async function requirePaid(request, env) {
  const session = await getSession(request, env).catch(() => null);
  if (!session || session.tier === "free") {
    return { error: json({ error: "paid_plan_required" }, 401) };
  }
  return { session };
}

const rateBuckets = new Map();
function rateLimited(key, limit, windowMs) {
  const now = Date.now();
  const b = rateBuckets.get(key) || { count: 0, start: now };
  if (now - b.start > windowMs) {
    b.count = 0;
    b.start = now;
  }
  b.count += 1;
  rateBuckets.set(key, b);
  return b.count > limit;
}

function contactIp(request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for") ||
    "unknown"
  );
}

// --- Auth -----------------------------------------------------------------

function authConfig(env) {
  // Sign-in is available with a direct Google client or with the platform
  // bridge (broker) pair mounted on this site. Free-first launch keeps the
  // visible entry points closed; this only reports readiness.
  const direct = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const broker = Boolean(env.SHIPSITE_BRIDGE_URL && env.SHIPSITE_BRIDGE_KEY);
  return json({ sign_in_ready: direct || broker });
}

function googleStart(request, env, url) {
  // A mounted broker handles sign-in in handleShipsiteAuth above this handler;
  // we only get here when no broker matched, so a direct client is required.
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    const accepts = (request.headers.get("accept") || "").includes("text/html");
    if (accepts) {
      return Response.redirect(new URL("/?sign_in=google_auth_not_configured", url).toString(), 302);
    }
    return json({ error: "google_auth_not_configured" }, 409);
  }
  const state = id("st");
  const redirectUri = new URL("/api/auth/google/callback", url).toString();
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  auth.searchParams.set("redirect_uri", redirectUri);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("scope", "openid email profile");
  auth.searchParams.set("state", state);
  return new Response(null, {
    status: 302,
    headers: {
      location: auth.toString(),
      "set-cookie": sessionCookie(state, 600),
    },
  });
}

async function googleCallback(request, env, url) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return Response.redirect(new URL("/?sign_in=google_auth_not_configured", url).toString(), 302);
  }
  const code = url.searchParams.get("code");
  if (!code) return Response.redirect(new URL("/?sign_in=google_sign_in_failed", url).toString(), 302);
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: new URL("/api/auth/google/callback", url).toString(),
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) throw new Error("token_exchange_failed");
    const tokens = await tokenRes.json();
    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    if (!infoRes.ok) throw new Error("userinfo_failed");
    const info = await infoRes.json();
    const sid = id("se");
    const now = new Date();
    const expires = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
    await env.DB.prepare(
      "INSERT INTO sessions (id, email, tier, created_at, expires_at) VALUES (?, ?, 'free', ?, ?)",
    )
      .bind(sid, info.email, now.toISOString(), expires.toISOString())
      .run();
    return new Response(null, {
      status: 302,
      headers: {
        location: new URL("/", url).toString(),
        "set-cookie": sessionCookie(sid, 30 * 24 * 3600),
      },
    });
  } catch {
    return Response.redirect(new URL("/?sign_in=google_sign_in_failed", url).toString(), 302);
  }
}

// /api/auth/me reads the platform shipsite_sessions table (lib/shipsite-auth.mjs);
// legacy local ps_session rows stay valid as a fallback.
async function authMe(request, env) {
  const shipsite = await getShipsiteSession(request, env).catch(() => null);
  if (shipsite) {
    const { tier, subscription } = await buyerTier(env, shipsite.user_email, shipsite.user_sub);
    return json({
      signedIn: true,
      user: { email: shipsite.user_email, name: null, picture: null },
      plan: tier || "free",
      subscription,
    });
  }
  const legacy = await getSession(request, env).catch(() => null);
  if (!legacy) return json({ signedIn: false }, 401);
  return json({
    signedIn: true,
    user: { email: legacy.email, name: null, picture: null },
    plan: legacy.tier || "free",
    subscription: Boolean(legacy.tier && legacy.tier !== "free"),
  });
}

async function authLogout(request, env) {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8" });
  headers.append("set-cookie", shipsiteSessionCookie("", 0));
  headers.append("set-cookie", `${SHIPSITE_HINT_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  headers.append("set-cookie", sessionCookie("", 0));
  if (env.DB !== undefined) {
    const shipsite = await getShipsiteSession(request, env).catch(() => null);
    if (shipsite?.id) {
      await env.DB.prepare("DELETE FROM shipsite_sessions WHERE id = ?").bind(shipsite.id).run().catch(() => {});
    }
    const legacy = await getSession(request, env).catch(() => null);
    if (legacy?.id) {
      await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(legacy.id).run().catch(() => {});
    }
  }
  if ((request.headers.get("accept") || "").includes("text/html")) {
    const redirectHeaders = new Headers({ location: "/" });
    for (const c of headers.getSetCookie()) redirectHeaders.append("set-cookie", c);
    return new Response(null, { status: 303, headers: redirectHeaders });
  }
  return new Response(JSON.stringify({ signedOut: true }), { status: 200, headers });
}

// --- Payments ---------------------------------------------------------------

function tierLimits(tier) {
  return TIERS[tier] || TIERS.free;
}

// Stripe price/tier id used on checkout sessions, subscriptions and payment
// intents: "pro" / "pro-annual" / "studio" / "studio-annual".
function tierId(plan, period) {
  return period === "yearly" ? `${plan}-annual` : plan;
}

function orderId() {
  return "po_" + crypto.randomUUID().replace(/-/g, "");
}

async function payPlan(request, env) {
  const session = await getSession(request, env).catch(() => null);
  if (!session) {
    return json({ tier: "free", limits: tierLimits("free") });
  }
  return json({
    tier: session.tier,
    period: session.period || null,
    limits: tierLimits(session.tier),
  });
}

// Intro offers from the pricing contract: new customers pay half for the
// first month, then the regular price. Applied as a once coupon on the
// subscription's first invoice — never a code the buyer types.
const INTRO_OFFERS = {
  "pro-intro": { plan: "pro", period: "monthly", percentOff: 50 },
  "studio-intro": { plan: "studio", period: "monthly", percentOff: 50 },
};

async function ensureIntroCoupon(key, couponId, percentOff) {
  // Create once; a repeat answers resource_already_exists, which is fine.
  await fetch("https://api.stripe.com/v1/coupons", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id: couponId, percent_off: String(percentOff), duration: "once" }),
  }).catch(() => null);
}

async function payCheckout(request, env, url) {
  const key = paymentKey(env);
  // The address is /api/pay/checkout?plan=<tier id>; the tier id carries the
  // period (pro / pro-annual / studio / studio-annual). Accept the older
  // plan+period form too so existing links keep working.
  let plan = url.searchParams.get("plan") || "";
  let period = url.searchParams.get("period") || "";
  if (plan.endsWith("-annual")) {
    period = "yearly";
    plan = plan.slice(0, -"-annual".length);
  } else if (!period) {
    period = "monthly";
  }
  const prices = {
    "pro:monthly": env.PAYMENT_PRICE_PRO_MONTHLY,
    "pro:yearly": env.PAYMENT_PRICE_PRO_YEARLY,
    "studio:monthly": env.PAYMENT_PRICE_STUDIO_MONTHLY,
    "studio:yearly": env.PAYMENT_PRICE_STUDIO_YEARLY,
  };
  const priceId = prices[`${plan}:${period}`];
  if (!key || !priceId) {
    return json({ error: "checkout_not_available" }, 503);
  }
  const offer = url.searchParams.get("offer") || "";
  const intro = INTRO_OFFERS[offer];
  const applyIntro = Boolean(intro && intro.plan === plan && intro.period === period);
  const session = await getSession(request, env).catch(() => null);
  const origin = new URL(request.headers.get("origin") || url.origin);
  const oid = orderId();
  const body = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    success_url: `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/pricing/?checkout=cancelled`,
    "metadata[plan]": plan,
    "metadata[period]": period,
    "metadata[shipsite_project_id]": env.SHIPSITE_PROJECT_ID || "",
    "metadata[shipsite_tier_id]": tierId(plan, period),
    "metadata[order_id]": oid,
    client_reference_id: session ? session.id : "",
    "subscription_data[metadata][shipsite_project_id]": env.SHIPSITE_PROJECT_ID || "",
    "subscription_data[metadata][shipsite_tier_id]": tierId(plan, period),
    "subscription_data[metadata][order_id]": oid,
    "payment_intent_data[metadata][shipsite_project_id]": env.SHIPSITE_PROJECT_ID || "",
    "payment_intent_data[metadata][shipsite_tier_id]": tierId(plan, period),
    "payment_intent_data[metadata][order_id]": oid,
  });
  if (applyIntro) {
    const couponId = `shipsite_${offer}`;
    await ensureIntroCoupon(key, couponId, intro.percentOff);
    body.set("subscription_data[discounts][0][coupon]", couponId);
  }
  // Persist the opaque order before redirect so return/webhook paths can join
  // this exact checkout to this order, and never infer the buyer from a
  // pending row alone.
  if (env.DB !== undefined) {
    await env.DB.prepare(
      `INSERT INTO orders (order_id, tier, period, status, buyer_email, user_sub, amount_usd, currency, livemode, granted_at, updated_at)
       VALUES (?, ?, ?, 'pending', ?, ?, NULL, 'usd', ?, ?, ?)
       ON CONFLICT (order_id) DO NOTHING`,
    )
      .bind(
        oid,
        tierId(plan, period),
        period,
        session?.email || null,
        null,
        planMode(env) === "live" ? 1 : 0,
        new Date().toISOString(),
        new Date().toISOString(),
      )
      .run()
      .catch(() => {});
  }
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: data.error?.code || "checkout_failed" }, 502);
  if (!data.url) return json({ error: "checkout_failed" }, 502);
  return json({ url: data.url, id: data.id });
}

async function stripeRetrieve(sessionId, env) {
  const key = paymentKey(env);
  if (!key) return null;
  const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (!res.ok) return null;
  return res.json();
}

async function grantPlan(env, sessionId, data) {
  if (!env.DB) return; // No database bound: nothing can be granted or recorded.
  const plan = data.metadata?.plan;
  const period = data.metadata?.period;
  if (!TIERS[plan]) return;
  const ref = data.client_reference_id;
  const now = new Date().toISOString();
  if (ref) {
    const existing = await env.DB.prepare("SELECT id FROM sessions WHERE id = ?").bind(ref).first();
    if (existing) {
      await env.DB.prepare(
        "UPDATE sessions SET tier = ?, period = ?, stripe_customer_id = ? WHERE id = ?",
      )
        .bind(plan, period, data.customer || null, ref)
        .run();
      return;
    }
  }
  const sid = id("se");
  const expires = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO sessions (id, email, tier, period, stripe_customer_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(sid, data.customer_email || data.customer_details?.email || "guest", plan, period, data.customer || null, now, expires)
    .run();
  await env.DB.prepare(
    "INSERT INTO grants (stripe_session_id, session_id, tier, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (stripe_session_id) DO NOTHING",
  )
    .bind(sessionId, sid, plan, now)
    .run();
}

async function payReturn(request, env, url) {
  const sessionId = url.searchParams.get("session_id");
  if (!sessionId) return json({ error: "missing_session_id" }, 400);
  const data = await stripeRetrieve(sessionId, env);
  if (!data) return json({ error: "checkout_not_found" }, 404);
  if (data.payment_status !== "paid" && data.status !== "complete") {
    return json({ error: "payment_not_settled" }, 402);
  }
  await grantPlan(env, sessionId, data);
  const target = new URL("/", url);
  if (data.client_reference_id) {
    target.searchParams.set("plan", data.metadata?.plan || "paid");
  }
  return Response.redirect(target.toString(), 302);
}

async function stripeSigValid(payload, sigHeader, secret) {
  const parts = Object.fromEntries(
    sigHeader.split(",").map((p) => p.split("=").map((s) => s.trim())),
  );
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const expected = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    expected,
    new TextEncoder().encode(`${parts.t}.${payload}`),
  );
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqual(hex, parts.v1);
}

function timingSafeEqual(hex, expected) {
  const a = String(hex);
  const b = String(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Grant one settled checkout to the buyer: entitlement on the order row and,
// for a browser session (client_reference_id), the plan on that session.
// Deduped by order (already active) and by Stripe session id (grants).
async function grantOrder(env, data) {
  const md = data.metadata || {};
  const rawTier = md.shipsite_tier_id || md.plan || "";
  const tier = String(rawTier).replace(/-annual$/, "");
  if (!TIERS[tier]) return false; // Unknown tier: reject, never grant.
  const oid = md.order_id || data.id;
  const now = new Date().toISOString();
  const existing = await env.DB.prepare(
    "SELECT status FROM orders WHERE order_id = ?",
  ).bind(oid).first();
  if (existing?.status === "active") return { granted: true, duplicate: true };
    // A canceled or refunded order must not be reopened by an event retried
  // with a different event id: only a pending order may be granted.
  if (existing && existing.status !== "pending") {
    return { granted: false, rejected: existing.status };
  }
  // The order's approved price must still match the amount we are about to
  // grant. Unknown amounts do not unlock paid plans: they stay pending.
  if (existing && amountUsd > 0 && existing.amount_usd > 0 && Number(existing.amount_usd) !== amountUsd) {
    return { granted: false, rejected: "price_mismatch" };
  }
  if (existing) {
      await env.DB.prepare(
        `UPDATE orders SET status = 'active', tier = ?, period = ?, buyer_email = COALESCE(buyer_email, ?),
        amount_usd = ?, currency = ?, livemode = ?, stripe_customer_id = COALESCE(stripe_customer_id, ?),
        stripe_subscription_id = COALESCE(stripe_subscription_id, ?), stripe_payment_intent = COALESCE(stripe_payment_intent, ?),
        granted_at = COALESCE(granted_at, ?), updated_at = ? WHERE order_id = ?`,
    )
      .bind(tier, md.period || null, data.customer_details?.email || data.customer_email || null,
        (data.amount_total ?? 0) / 100, (data.currency || "usd").toLowerCase(),
        data.livemode ? 1 : 0, data.customer || null, data.subscription || null,
        data.payment_intent || null, now, now, oid)
      .run();
  } else {
    await env.DB.prepare(
      `INSERT INTO orders (order_id, tier, period, status, buyer_email, user_sub, amount_usd, currency, livemode,
        stripe_customer_id, stripe_subscription_id, stripe_payment_intent, granted_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(oid, tier, md.period || null, data.customer_details?.email || data.customer_email || null,
        md.user_sub || null, (data.amount_total ?? 0) / 100, (data.currency || "usd").toLowerCase(),
        data.livemode ? 1 : 0, data.customer || null, data.subscription || null,
        data.payment_intent || null, now, now)
      .run();
  }
  // Browser-session entitlement (legacy anonymous checkout flow).
  if (data.client_reference_id) await grantPlan(env, data.id, data);
  return { granted: true };
}


// Shared Stripe fulfillment. `event` must already be signature-verified by the
// caller (the direct webhook or the shipsite relay). Deduped by Stripe event id
// (receipt table shared with the relay) and by order/business effect. Returns
// { received: true } only after the DB writes commit; throws on failure.
export async function fulfillStripeEvent(event, env) {
  if (!env.DB) throw new Error("fulfillment_db_missing");
  const data = event.data?.object || {};
  const md = data.metadata || {};
  const projectId = env.SHIPSITE_PROJECT_ID;
  // Another project's notification: acknowledge without side effects.
  if (projectId && md.shipsite_project_id && md.shipsite_project_id !== projectId) {
    return { received: true, ignored: true };
  }
  // Event-id dedupe across the direct webhook and the relay.
  const seen = await env.DB.prepare(
    "SELECT event_id FROM shipsite_relay_events WHERE event_id = ?",
  ).bind(event.id).first();
  if (seen) return { received: true, duplicate: true };
  // Business-effect dedupe: the same effect (order granted, subscription
  // canceled, refund recorded) may arrive under two different event ids —
  // the direct webhook and the relay. A unique index on business_key no-ops
  // the second; events without a business key keep event-id-only dedupe.
  const businessKey = stripeBusinessKey(event.type, data, md);
  if (businessKey) {
    try {
      const dup = await env.DB.prepare(
        "SELECT event_id FROM shipsite_relay_events WHERE business_key = ?",
      ).bind(businessKey).first();
      if (dup) return { received: true, duplicate: true };
    } catch {
      // Column missing until migrations/0004 runs: event-id dedupe still holds.
    }
  }
  let outcome;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      if (data.payment_status !== "paid" && data.status !== "complete") {
        outcome = { received: true, ignored: true };
        break;
      }
      outcome = await grantOrder(env, data);
      break;
    case "invoice.paid": {
      // Subscription renewal: keep the entitlement active.
      const sub = data.subscription;
      if (sub && !md.shipsite_project_id) {
        await env.DB.prepare(
          "UPDATE orders SET status = 'active', updated_at = ? WHERE stripe_subscription_id = ?",
        ).bind(new Date().toISOString(), sub).run();
      }
      outcome = { received: true };
      break;
    }
    case "customer.subscription.deleted":
    case "customer.subscription.canceled": {
      const sub = data.id || data.subscription;
      if (sub) {
        await env.DB.prepare(
          "UPDATE orders SET status = 'canceled', updated_at = ? WHERE stripe_subscription_id = ?",
        ).bind(new Date().toISOString(), sub).run();
      }
      outcome = { received: true };
      break;
    }
    case "charge.refunded":
    case "refund.created": {
      const refundId = data.id || data.refund || data.refunds?.data?.[0]?.id || null;
      const pi = data.payment_intent || data.object?.payment_intent || null;
      if (refundId && pi) {
        const row = await env.DB.prepare(
          "SELECT stripe_refund_id FROM orders WHERE stripe_payment_intent = ?",
        ).bind(pi).first();
        if (row && !row.stripe_refund_id) {
          await env.DB.prepare(
            "UPDATE orders SET status = 'refunded', stripe_refund_id = ?, updated_at = ? WHERE stripe_payment_intent = ?",
          ).bind(refundId, new Date().toISOString(), pi).run();
        }
      }
      outcome = { received: true };
      break;
    }
    default:
      outcome = { received: true, ignored: true };
  }
  if (outcome === false) return false; // Unknown tier or failed grant: caller answers 500.
  // Receipt only after the writes above have committed. Unique event id AND
  // unique business key: a second event for the same effect no-ops even under
  // a new event id (INSERT OR IGNORE keeps the first receipt's business key).
  try {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO shipsite_relay_events (event_id, event_type, business_key, processed_at_ms) VALUES (?, ?, ?, ?)",
    ).bind(event.id, String(event.type || ""), businessKey || null, Date.now()).run();
  } catch (err) {
    // Unique business_key raced with a concurrent grant for the same effect:
    // the other writer's writes already committed — acknowledge as duplicate.
    const msg = String((err && err.message) || err);
    if (/UNIQUE constraint failed/i.test(msg)) return { received: true, duplicate: true };
    // Column missing on a database that has not run migrations yet: keep
    // event-id dedupe working (receipt without the business key).
    if (/no column named|has no column named/i.test(msg)) {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO shipsite_relay_events (event_id, event_type, processed_at_ms) VALUES (?, ?, ?)",
      ).bind(event.id, String(event.type || ""), Date.now()).run();
      return { received: true, ...(outcome && typeof outcome === "object" ? outcome : {}) };
    }
    throw err;
  }
  return { received: true, ...(outcome && typeof outcome === "object" ? outcome : {}) };
}

// Identity of the business effect a Stripe event carries, used to dedupe the
// direct webhook and the relay against each other (same effect, two event ids).
// Unknown/foreign/unhandled types return null: event-id-only dedupe applies.
function stripeBusinessKey(type, data, md) {
  const proj = md && md.shipsite_project_id ? String(md.shipsite_project_id) : "";
  const order = md && md.order_id ? String(md.order_id) : "";
  switch (type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return order ? `grant:${proj}:${order}` : null;
    case "invoice.paid": {
      const sub = data.subscription || "";
      return sub ? `renew:${proj}:${sub}` : null;
    }
    case "customer.subscription.deleted":
    case "customer.subscription.canceled": {
      const sub = data.id || data.subscription || "";
      return sub ? `cancel:${proj}:${sub}` : null;
    }
    case "charge.refunded":
    case "refund.created": {
      const refundId = data.id || data.refund || (data.refunds && data.refunds.data && data.refunds.data[0] && data.refunds.data[0].id) || "";
      const pi = data.payment_intent || (data.object && data.object.payment_intent) || "";
      if (refundId) return `refund:${proj}:${refundId}`;
      return pi ? `refund:${proj}:${pi}` : null;
    }
    default:
      return null;
  }
}

async function payWebhook(request, env) {
  const payload = await request.text();
  const secret = env.PAYMENT_WEBHOOK_SECRET;
  if (secret) {
    const sig = request.headers.get("stripe-signature");
    if (!sig || !(await stripeSigValid(payload, sig, secret))) {
      return json({ error: "invalid_signature" }, 400);
    }
  }
  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return json({ error: "invalid_payload" }, 400);
  }
  try {
    const r = await fulfillStripeEvent(event, env);
    if (r === false) return json({ error: "fulfillment_failed" }, 500);
  } catch {
    return json({ error: "fulfillment_failed" }, 500);
  }
  return json({ received: true });
}

async function payPortal(request, env, url) {
  const key = paymentKey(env);
  const session = await getSession(request, env).catch(() => null);
  if (!key) return json({ error: "billing_portal_not_available" }, 503);
  if (!session || !session.stripe_customer_id) {
    return json({ error: "no_subscription" }, 404);
  }
  const origin = new URL(request.headers.get("origin") || url.origin);
  const res = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      customer: session.stripe_customer_id,
      return_url: origin.toString(),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: data.error?.code || "portal_failed" }, 502);
  if (!data.url) return json({ error: "portal_failed" }, 502);
  return json({ url: data.url });
}

// --- Tool data --------------------------------------------------------------

async function phrasesList(request, env) {
  const paid = await requirePaid(request, env);
  if (paid.error) return paid.error;
  const rows = await env.DB.prepare(
    "SELECT id, original, replacement, created_at FROM phrases WHERE session_id = ? ORDER BY id DESC",
  )
    .bind(paid.session.id)
    .all();
  return json({ phrases: rows.results || [] });
}

async function phrasesAdd(request, env) {
  const paid = await requirePaid(request, env);
  if (paid.error) return paid.error;
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const original = String(body.original || "").slice(0, 200);
  const replacement = String(body.replacement || "").slice(0, 200);
  if (!original || !replacement) return json({ error: "original_and_replacement_required" }, 400);
  const limit = tierLimits(paid.session.tier).phraseLimit;
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM phrases WHERE session_id = ?",
  )
    .bind(paid.session.id)
    .first();
  if ((count?.n || 0) >= limit) return json({ error: "phrase_limit_reached", limit }, 403);
  const res = await env.DB.prepare(
    "INSERT INTO phrases (session_id, original, replacement, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(paid.session.id, original, replacement, new Date().toISOString())
    .run();
  return json({ id: res.meta.last_row_id });
}

async function phrasesDelete(request, env, url) {
  const paid = await requirePaid(request, env);
  if (paid.error) return paid.error;
  const rid = Number(url.pathname.split("/").pop());
  if (!rid) return json({ error: "invalid_id" }, 400);
  await env.DB.prepare("DELETE FROM phrases WHERE id = ? AND session_id = ?")
    .bind(rid, paid.session.id)
    .run();
  return json({ deleted: true });
}

async function batchCreate(request, env) {
  const paid = await requirePaid(request, env);
  if (paid.error) return paid.error;
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const docs = Array.isArray(body.documents) ? body.documents : null;
  const mode = body.mode === "characters" ? "characters" : "words";
  const value = Number(body.value);
  if (!docs || !docs.length || !Number.isFinite(value) || value <= 0) {
    return json({ error: "documents_and_value_required" }, 400);
  }
  const limit = tierLimits(paid.session.tier).batchLimit;
  if (docs.length > limit) {
    return json({ error: "batch_limit_reached", limit, requested: docs.length }, 403);
  }
  const bid = id("ba");
  const now = new Date();
  await env.DB.prepare(
    "INSERT INTO batches (id, session_id, status, doc_count, mode, value, created_at, expires_at) VALUES (?, ?, 'processing', ?, ?, ?, ?, ?)",
  )
    .bind(bid, paid.session.id, docs.length, mode, value, now.toISOString(), new Date(now.getTime() + 24 * 3600 * 1000).toISOString())
    .run();
  return json({ id: bid, status: "processing" });
}

async function batchGet(request, env, url) {
  const paid = await requirePaid(request, env);
  if (paid.error) return paid.error;
  const bid = url.pathname.split("/").pop();
  const row = await env.DB.prepare(
    "SELECT id, status, doc_count, mode, value, result, created_at FROM batches WHERE id = ? AND session_id = ?",
  )
    .bind(bid, paid.session.id)
    .first();
  if (!row) return json({ error: "not_found" }, 404);
  return json(row);
}

async function exportsAdd(request, env) {
  const paid = await requirePaid(request, env);
  if (paid.error) return paid.error;
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const retention = tierLimits(paid.session.tier).exportRetentionDays;
  if (!retention) return json({ error: "export_history_paid_only" }, 401);
  await env.DB.prepare(
    "INSERT INTO exports (session_id, kind, mode, value, before_words, after_words, cuts, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      paid.session.id,
      String(body.kind || "txt").slice(0, 20),
      body.mode === "characters" ? "characters" : "words",
      Number(body.value) || 0,
      Number(body.beforeWords) || 0,
      Number(body.afterWords) || 0,
      Number(body.cuts) || 0,
      new Date().toISOString(),
    )
    .run();
  return json({ saved: true });
}

async function contactAdd(request, env) {
  if (rateLimited(`contact:${contactIp(request)}`, 3, 3600 * 1000)) {
    return json({ error: "too_many_requests" }, 429);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const email = String(body.email || "").trim().slice(0, 200);
  const message = String(body.message || "").trim().slice(0, 5000);
  if (!email.includes("@") || !message) {
    return json({ error: "email_and_message_required" }, 400);
  }
  await env.DB.prepare(
    "INSERT INTO contacts (email, message, created_at) VALUES (?, ?, ?)",
  )
    .bind(email, message, new Date().toISOString())
    .run();
  return json({ stored: true });
}

// --- Router -----------------------------------------------------------------

export async function handleApi(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/api";
  const seg = path.split("/").slice(1); // ["api", ...]
  try {
    if (path === "/api/auth/config") return authConfig(env);
    if (path === "/api/auth/google/start") return googleStart(request, env, url);
    if (path === "/api/auth/google/callback") return await googleCallback(request, env, url);
    if (path === "/api/auth/me") return await authMe(request, env);
    if (path === "/api/auth/logout") return await authLogout(request, env);
    if (path === "/api/pay/plan") return await payPlan(request, env);
    if (path === "/api/pay/checkout") return await payCheckout(request, env, url);
    if (path === "/api/pay/return") return await payReturn(request, env, url);
    if (path === "/api/pay/webhook") return await payWebhook(request, env);
    if (path === "/api/pay/portal") return await payPortal(request, env, url);
    if (path === "/api/_site/contact" && request.method === "POST") return await contactAdd(request, env);
    if (path === "/api/_site/events" && request.method === "POST") {
      if (env.DB === undefined) return json({ error: "database_unavailable" }, 404);
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid_json" }, 400);
      }
      const eventId = await recordEvent(env.DB, body);
      return json({ id: eventId }, eventId ? 200 : 202);
    }
    if (seg[1] === "tools") {
      if (seg[2] === "phrases") {
        if (request.method === "GET") return await phrasesList(request, env);
        if (request.method === "POST") return await phrasesAdd(request, env);
        if (request.method === "DELETE") return await phrasesDelete(request, env, url);
      }
      if (seg[2] === "batch") {
        if (request.method === "POST") return await batchCreate(request, env);
        if (request.method === "GET") return await batchGet(request, env, url);
      }
      if (seg[2] === "exports" && request.method === "POST") return await exportsAdd(request, env);
    }
    return json({ error: "not_found" }, 404);
  } catch (err) {
    if (env.DB === undefined) return json({ error: "database_unavailable" }, 503);
    if (isBodyError(err)) return json({ error: "invalid_response" }, 502);
    return json({ error: "internal_error" }, 500);
  }
}
