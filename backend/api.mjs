// Paragraph Shortener backend: auth (Google), payments (Stripe), saved phrases,
// batch jobs, export history and the contact form. The Worker routes /api/* here.
// Tier limits come from the pricing contract:
// free: 1 document, no phrase list; Pro: 10 docs, 200 phrases; Studio: 30 docs,
// 1000 phrases, export history kept 90 days.
import { verifyRelaySignature } from "../lib/shipsite-relay.mjs";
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

const PS_SITE = "prj_13ee1b7e-607";
const PS_TERMS = {
  pro: { monthly: 700, yearly: 7000 },
  studio: { monthly: 1200, yearly: 12000 },
};
const isLive = env => env.SHIPSITE_ENVIRONMENT === "production";
export function siteContext(request, env) {
  const url = new URL(request.url);
  return url.protocol === "https:" && env.SHIPSITE_PROJECT_ID === PS_SITE &&
    (!env.SHIPSITE_BRIDGE_PROJECT || env.SHIPSITE_BRIDGE_PROJECT === PS_SITE) &&
    (isLive(env) ? ["paragraphshortener.com", "www.paragraphshortener.com"].includes(url.host)
      : env.SHIPSITE_ENVIRONMENT === "preview" && url.host === "paragraphshortener-com-preview.xjtumj.workers.dev");
}
function paymentKey(env) {
  if (env.PAYMENT_PROVIDER && env.PAYMENT_PROVIDER !== "stripe") return null;
  if (isLive(env)) return /^(sk|rk)_live_/.test(env.PAYMENT_SECRET_KEY || "") ? env.PAYMENT_SECRET_KEY : null;
  return env.SHIPSITE_ENVIRONMENT === "preview" && /^(sk|rk)_test_/.test(env.PAYMENT_TEST_SECRET_KEY || "") ? env.PAYMENT_TEST_SECRET_KEY : null;
}
function cookieValue(request, key) {
  const fields = (request.headers.get("cookie") || "").split(";").map(x => x.trim()).filter(x => x.startsWith(key + "="));
  return fields.length === 1 ? fields[0].slice(key.length + 1) : fields.length ? "" : null;
}
const timeValid = v => {
  const timestamp = /^\d{10,13}$/.test(String(v)) ? Number(v) * (Number(v) < 1e12 ? 1000 : 1) : Date.parse(v);
  return Number.isFinite(timestamp) && timestamp > Date.now();
};
async function getShipsiteSession(request, env) {
  const token = cookieValue(request, SHIPSITE_SESSION_COOKIE);
  if (!siteContext(request, env) || !env.DB || !/^[A-Za-z0-9_-]{16,128}$/.test(token || "")) return null;
  const row = await env.DB.prepare("SELECT id,user_sub,user_email,expires_at FROM shipsite_sessions WHERE token_hash=? LIMIT 1")
    .bind(await sha256Hex(token)).first();
  return row?.user_sub && timeValid(row.expires_at) ? row : null;
}
async function getSession(request, env) {
  if (!siteContext(request, env) || !env.DB) return null;
  if (cookieValue(request, SHIPSITE_SESSION_COOKIE) !== null) {
    const row = await getShipsiteSession(request, env);
    if (!row) return null;
    const plan = await buyerTier(env, row.user_sub);
    return { id:row.user_sub, email:row.user_email, subject:row.user_sub, ...plan };
  }
  // Keep the original local cookie usable for its own existing rights.
  // Only a stable site subject can start a new subscription.
  const sid = cookieValue(request, SESSION_COOKIE);
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(sid || "")) return null;
  const row = await env.DB.prepare("SELECT id,email,tier,period,expires_at,stripe_customer_id FROM sessions WHERE id=?").bind(sid).first();
  return row && timeValid(row.expires_at) ? row : null;
}
const noPlan = { tier:"free", period:null, subscription:false, stripe_customer_id:null };
function baseTier(tier) {
  return /^(pro|studio)(-annual)?$/.test(tier) ? tier.split("-")[0] : "free";
}
async function buyerTier(env, sub) {
  if (!sub || !env.DB) return noPlan;
  const ps = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ps_paid_periods'").first();
  const guard = ps ? " AND (NOT EXISTS(SELECT 1 FROM ps_paid_periods x WHERE x.order_id=o.order_id) OR EXISTS(SELECT 1 FROM ps_paid_periods x WHERE x.order_id=o.order_id AND x.ends_at>unixepoch() AND x.revoked=0))" : "";
  const row = await env.DB.prepare("SELECT tier,period,stripe_customer_id FROM orders o WHERE o.user_sub=? AND o.livemode=? AND o.status='active'" + guard +
    " ORDER BY CASE WHEN tier IN ('studio','studio-annual') THEN 1 ELSE 0 END DESC, granted_at DESC LIMIT 1")
    .bind(sub, Number(isLive(env))).first();
  const tier = baseTier(row?.tier);
  return tier !== "free" ? {tier, period:row.period, subscription:true, stripe_customer_id:row.stripe_customer_id} : noPlan;
}
export async function accountWithPlan(request, env, response) {
  if (!siteContext(request, env)) return json({signedIn:false},401);
  if (cookieValue(request, SHIPSITE_SESSION_COOKIE) === null) {
    const old = await getSession(request, env).catch(() => null);
    return old ? json({signedIn:true,user:{email:old.email},plan:baseTier(old.tier),subscription:baseTier(old.tier)!=="free"}) : response;
  }
  if (!response.ok) return response;
  const info = await response.clone().json().catch(() => null);
  const access = await getSession(request, env).catch(() => null);
  if (!info?.signedIn || !access?.subject) return json({signedIn:false},401,{"cache-control":"no-store"});
  return json({...info, plan:access.tier, subscription:access.subscription},200,{"cache-control":"no-store"});
}

function sessionCookie(value, maxAge) {
  const secure = " Secure;";
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=${maxAge}`;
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


async function requirePaid(request, env) {
  const session = await getSession(request, env).catch(() => null);
  if (!session || baseTier(session.tier) === "free") {
    return { error: json({ error: "paid_plan_required" }, 401) };
  }
  return { session:{ ...session, tier:baseTier(session.tier) } };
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
    const tokenRes = await noRedirectFetch("https://oauth2.googleapis.com/token", {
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
    const infoRes = await noRedirectFetch("https://openidconnect.googleapis.com/v1/userinfo", {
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
    const { tier, subscription } = await buyerTier(env, shipsite.user_sub);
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

const validId = (v, kind) => typeof v==="string" && v.startsWith(kind+"_") && /^[a-z0-9_]{4,170}$/i.test(v);
const ref = value => typeof value === "string" ? value : value?.id || null;
const htmlRequest = r => r.headers.get("sec-fetch-mode") === "navigate" || (r.headers.get("accept")||"").includes("text/html");
const jump = to => new Response(null, {status:303,headers:{location:to,"cache-control":"no-store","referrer-policy":"no-referrer"}});
function priceFor(env, tier, period) {
  const name = "PAYMENT_PRICE_" + tier.toUpperCase() + "_" + period.toUpperCase();
  const options = [env[name],env[name.replace(/LY$/,"")]].filter(Boolean);
  return new Set(options).size===1 && validId(options[0],"price") ? options[0] : null;
}
function directSecret(env) {
  return isLive(env) ? env.PAYMENT_WEBHOOK_SECRET : env.PAYMENT_TEST_WEBHOOK_SECRET;
}
function payStatus(request,env) {
  const scoped = siteContext(request,env);
  const keysBound = scoped && !!paymentKey(env);
  const prices = ["pro","studio"].flatMap(tier => ["monthly","yearly"].map(period=>priceFor(env,tier,period)));
  const catalogReady = keysBound && prices.every(Boolean) && new Set(prices).size===4;
  const closed = [env.PAYMENT_SALES_ENABLED,env.PAYMENT_CHECKOUT_ENABLED,env.PUBLIC_SALES_ALLOWED].some(value=>/^(?:false|0|off|disabled)$/i.test(String(value))) ||
    [env.PAYMENT_DISABLED,env.PAYMENT_CHECKOUT_DISABLED].some(value=>/^(?:true|1|on)$/i.test(String(value)));
  const receiver = (directSecret(env)||"").length>=32 || (isLive(env) && (env.OWNER_RELAY_SECRET||"").length>=32 && String(env.PAYMENT_RELAY_VERIFIED)==="true");
  const ready = !!(env.DB && catalogReady && receiver && !closed);
  return {project:PS_SITE, mode:planMode(env), provider:"stripe", keysBound, catalogReady, checkoutReady:ready, ready};
}
async function returningBuyer(env,subject) {
  if (!subject) return false;
  return !!await env.DB.prepare("SELECT 1 AS paid FROM orders WHERE user_sub=? AND livemode=? AND granted_at IS NOT NULL AND status IN ('active','paid','canceled','cancelled','expired','refunded') LIMIT 1")
    .bind(subject,Number(isLive(env))).first();
}
async function payPlan(request, env) {
  const account = await getSession(request,env);
  // A cookie-free visitor gets only the free plan and the public limits:
  // no buyer identity, no private grants, no buyer-derived queries.
  if (!account) return json({
    signedIn:false, tier:"free", period:null, limits:tierLimits("free"),
    subscription:false, returning:false, checkoutReady:payStatus(request,env).ready, account:null
  },200,{"cache-control":"no-store"});
  const tier = baseTier(account.tier);
  const canBuy=payStatus(request,env).ready;
  return json({
    signedIn:true, tier, period:account.period || null, limits:tierLimits(tier),
    subscription:tier!=="free", returning:await returningBuyer(env,account.subject),
    checkoutReady:canBuy, account:tier!=="free" ? await sha256Hex(PS_SITE+"/"+planMode(env)+"/"+account.id) : null
  },200,{"cache-control":"no-store"});
}

const booted = new WeakSet();
async function paySchema(db) {
  if (booted.has(db)) return;
  // Existing orders and subscriptions stay in place. Keep provider identifiers
  // separate from local sessions. Refunds may arrive before the paid event.
  const ddl = [
    "CREATE TABLE IF NOT EXISTS ps_checkout (order_id TEXT PRIMARY KEY,session_id TEXT UNIQUE,price TEXT NOT NULL,cents INTEGER NOT NULL,ends_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS ps_paid_periods (invoice TEXT PRIMARY KEY,order_id TEXT NOT NULL,intent TEXT UNIQUE,charge TEXT UNIQUE,cents INTEGER NOT NULL,ends_at INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0)",
    "CREATE INDEX IF NOT EXISTS ps_owner_period ON ps_paid_periods(order_id,ends_at)",
    "CREATE TABLE IF NOT EXISTS ps_refunds (refund TEXT PRIMARY KEY,mode INTEGER NOT NULL,intent TEXT,charge TEXT,invoice TEXT,cents INTEGER NOT NULL,cumulative INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS ps_ended (subscription TEXT PRIMARY KEY,mode INTEGER NOT NULL,order_id TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS ps_processed (event_id TEXT PRIMARY KEY,kind TEXT NOT NULL,order_id TEXT NOT NULL)"
  ];
  const r=await db.batch(ddl.map(s=>db.prepare(s)));
  if (r.some(x=>!x.success)) throw new Error("billing_unavailable");
  booted.add(db);
}
async function stripe(env,path,params=null,idem=null) {
  const key=paymentKey(env);
  if (!key) throw new Error("missing_provider");
  const headers={authorization:"Bearer "+key};
  if (idem) headers["Idempotency-Key"]=idem;
  if (params) headers["content-type"]="application/x-www-form-urlencoded";
  const response=await fetch("https://api.stripe.com/v1/"+path,{
    method:params?"POST":"GET", headers, redirect:"manual", signal:AbortSignal.timeout(8500),
    ...(params?{body:params.toString()}:{}),
  });
  if (response.status === 0 || (response.status >= 300 && response.status < 400))
    throw new Error("provider_redirect_rejected");
  if (!response.ok) throw new Error("provider_unavailable");
  return response.json();
}

// workerd does not support redirect:"error" on fetch. Fail closed instead:
// never follow a redirect hop, so credentials never reach a 3xx target.
async function noRedirectFetch(url, options) {
  const response = await fetch(url, { ...options, redirect: "manual" });
  // status 0 = opaque redirect response (workerd returns 0 for a 3xx hop under "manual")
  if (response.status === 0 || (response.status >= 300 && response.status < 400))
    throw new Error("outbound_redirect_rejected");
  return response;
}
function tagsMatch(tags,order) {
  if (!tags) return true;
  const t=baseTier(order.tier), period=order.period;
  return ["project_id","shipsite_project_id"].every(k=>!tags[k]||tags[k]===PS_SITE) &&
    (!tags.order_id||tags.order_id===order.order_id) && (!tags.user_sub||tags.user_sub===order.user_sub) &&
    (!tags.plan||tags.plan===t) && (!tags.shipsite_tier_id||tags.shipsite_tier_id===tierId(t,period)) &&
    (!tags.tier_id||[t,tierId(t,period)].includes(tags.tier_id)) &&
    (!tags.period||[period,period?.replace(/ly$/,"")].includes(tags.period));
}
async function termsFor(env,tier,period,first) {
  const priceId=priceFor(env,tier,period);
  const amount=PS_TERMS[tier][period];
  if (!priceId) return null;
  const price=await stripe(env,"prices/"+priceId+"?expand[]=product");
  const product=price.product, live=isLive(env);
  const labels=[price.metadata,product?.metadata],order={tier,period};
  if (!labels.some(t=>t?.project_id===PS_SITE || t?.shipsite_project_id===PS_SITE) || !labels.every(t=>tagsMatch(t,order)) ||
      price.id!==priceId || price.livemode!==live || !price.active || price.currency!=="usd" ||
      price.unit_amount!==amount || price.recurring?.interval!==period.replace(/ly$/,"") || price.recurring.interval_count!==1 ||
      price.recurring.usage_type==="metered" || !validId(product?.id,"prod") || !product.active || product.livemode!==live) return null;
  if (!first) return {priceId,cents:amount};
  const offer=price.metadata?.first_month_coupon || env["PAYMENT_COUPON_"+tier.toUpperCase()+"_MONTH"];
  if (!offer || !/^[A-Za-z0-9_-]{2,96}$/.test(offer))return null;
  const coupon=await stripe(env,"coupons/"+encodeURIComponent(offer));
  const net=coupon.percent_off!=null?amount*(1-coupon.percent_off/100):coupon.currency==="usd"?amount-coupon.amount_off:null;
  if (coupon.id!==offer || coupon.livemode!==live || !coupon.valid || coupon.duration!=="once" ||
      !tagsMatch(coupon.metadata,order) || net!==amount/2 ||
      (coupon.applies_to?.products && !coupon.applies_to.products.includes(product.id)))return null;
  return {priceId,cents:net,offer};
}
function purchaseChoice(url) {
  const q=url.searchParams;
  if (["plan","period","offer"].some(k=>q.getAll(k).length>1)) return null;
  const m=/^(pro|studio)(-annual)?$/.exec(q.get("plan")||"");
  if(!m)return null;
  const tier=m[1];
  const period=q.get("period") || (m[2]?"yearly":"monthly");
  const offer=q.get("offer") || "";
  if(!["monthly","yearly"].includes(period) || (m[2] && period!=="yearly") ||
    (offer && (period!=="monthly" || offer!==tier+"-intro"))) return null;
  return {tier,period,offer};
}
async function payCheckout(request,env,url) {
  const choice=purchaseChoice(url);
  const plan=choice?tierId(choice.tier,choice.period):"";
  const fail=(error,status=503)=>htmlRequest(request)?jump(url.origin+"/pricing/?checkout="+error+(plan?"&plan="+plan:"")):json({error},status);
  if (request.method!=="GET" && request.method!=="POST")return json({error:"method_not_allowed"},405);
  if (!choice)return fail("invalid_plan",400);
  if ((request.headers.get("origin") && request.headers.get("origin")!==url.origin) || request.headers.get("sec-fetch-site")==="cross-site") return fail("origin_mismatch",403);
  if (!payStatus(request,env).ready) return fail("checkout_not_available");
  try{
    const {tier,period,offer}=choice;
    const account=await getSession(request,env);
    if (!account?.subject) {
      if (!htmlRequest(request))return fail("sign_in",401);
      const back="/pricing/?plan="+plan+"&checkout=confirm";
      return jump(url.origin+"/api/auth/google/start?returnTo="+encodeURIComponent(back));
    }
    if(account.subscription) return fail("already_subscribed",409);
    const first=period==="monthly" && !(await returningBuyer(env,account.subject));
    if (offer && !first)return fail("offer_used",409);
    const checked=await termsFor(env,tier,period,first);
    if (!checked)return fail("offer_unavailable");
    const {priceId,cents}=checked, db=env.DB;
    await paySchema(db);
    const oid=orderId(), live=Number(isLive(env)), now=new Date().toISOString();
    const end=Math.floor(Date.now()/1000)+2100;
    const sql=(s,...args)=>db.prepare(s).bind(...args);
    const [saved,bound]=await db.batch([
      sql("INSERT INTO orders(order_id,tier,period,status,buyer_email,user_sub,amount_usd,currency,livemode,updated_at) "+
          "SELECT ?,?,?,'pending',?,?,?,'usd',?,? WHERE NOT EXISTS (SELECT 1 FROM orders o LEFT JOIN ps_checkout x ON x.order_id=o.order_id "+
          "WHERE o.user_sub=? AND o.livemode=? AND ((o.status='pending' AND x.ends_at>unixepoch()) OR "+
          "(o.status='active' AND (NOT EXISTS(SELECT 1 FROM ps_paid_periods p WHERE p.order_id=o.order_id) OR EXISTS(SELECT 1 FROM ps_paid_periods p WHERE p.order_id=o.order_id AND p.revoked=0 AND p.ends_at>unixepoch()))) OR "+
          "(?=1 AND o.granted_at IS NOT NULL AND o.status IN ('paid','active','refunded','expired','canceled','cancelled'))))",
        oid,tier,period,account.email,account.subject,cents/100,live,now,account.subject,live,Number(first)),
      sql("INSERT INTO ps_checkout(order_id,price,cents,ends_at) SELECT order_id,?,?,? FROM orders WHERE order_id=?",priceId,cents,end,oid)
    ]);
    if (saved.meta?.changes!==1 || bound.meta?.changes!==1) return fail("checkout_pending",409);
    const renew=PS_TERMS[tier][period]/100;
    const params=new URLSearchParams({
      mode:"subscription","line_items[0][price]":priceId,"line_items[0][quantity]":"1",
      success_url:url.origin+"/api/pay/return?session_id={CHECKOUT_SESSION_ID}",
      cancel_url:url.origin+"/pricing/?checkout=cancelled&plan="+plan,
      "custom_text[submit][message]":"Paragraph Shortener. Today $"+(cents/100).toFixed(2)+", then $"+renew+" per "+period.replace(/ly$/,"")+". Cancel anytime.",
      expires_at:String(end),client_reference_id:oid,customer_email:account.email
    });
    if (checked.offer)params.set("discounts[0][coupon]",checked.offer);
    for (const [k,v] of Object.entries({project_id:PS_SITE,shipsite_project_id:PS_SITE,plan:tier,tier_id:plan,shipsite_tier_id:plan,order_id:oid,period,user_sub:account.subject})){
      params.set("metadata["+k+"]",v);
      params.set("subscription_data[metadata]["+k+"]",v);
    }
    const checkout=await stripe(env,"checkout/sessions",params,oid);
    const target=new URL(checkout.url);
    if(target.origin!=="https://checkout.stripe.com" || target.username || target.password || !validId(checkout.id,"cs") ||
       checkout.livemode!==isLive(env) || checkout.mode!=="subscription" || checkout.amount_total!==cents ||
       checkout.currency!=="usd" || checkout.client_reference_id!==oid || checkout.metadata?.order_id!==oid ||
       checkout.metadata?.shipsite_project_id!==PS_SITE || checkout.metadata?.shipsite_tier_id!==plan ||
       !tagsMatch(checkout.metadata,{order_id:oid,tier,period,user_sub:account.subject}))return fail("checkout_mismatch");
    const updated=await sql("UPDATE ps_checkout SET session_id=? WHERE order_id=? AND session_id IS NULL",checkout.id,oid).run();
    if (updated.meta?.changes!==1)return fail("checkout_mismatch");
    return jump(target.href);
  }catch{return fail("checkout_not_available")}
}
async function payReturn(request,env,url) {
  // A browser return has no authority to grant a subscription.
  const back=code=>jump(url.origin+"/pricing/?checkout="+code);
  const sessionId=url.searchParams.get("session_id");
  const me=await getSession(request,env);
  if (!validId(sessionId,"cs")||!me?.subject)return back("unconfirmed");
  const match=await env.DB.prepare("SELECT o.status FROM orders o JOIN ps_checkout x ON x.order_id=o.order_id WHERE x.session_id=? AND o.user_sub=? AND o.livemode=?")
    .bind(sessionId,me.subject,Number(isLive(env))).first().catch(()=>null);
  return back(me.subscription && match?.status==="active"?"confirmed":match?.status==="pending"?"pending":"unconfirmed");
}
async function payPortal(request,env,url) {
  const fail=(error,status)=>htmlRequest(request)?jump(url.origin+"/pricing/?checkout="+error):json({error},status);
  try{
    const me=await getSession(request,env);
    if (!me)return fail("sign_in",401);
    if (!validId(me.stripe_customer_id,"cus") || !paymentKey(env))return fail("portal_unavailable",409);
    const res=await stripe(env,"billing_portal/sessions",new URLSearchParams({ customer:me.stripe_customer_id, return_url:url.origin+"/pricing/" }));
    const target=new URL(res.url);
    if (target.origin!=="https://billing.stripe.com" || target.username || target.password || res.customer!==me.stripe_customer_id ||
        res.livemode!==isLive(env))return fail("portal_unavailable",503);
    return jump(target.href);
  }catch{return fail("portal_unavailable",503)}
}

// Process only provider-signed deliveries. Checkout returns never call this.
// One invoice is one period, even across Checkout, invoice, direct and relay.
const invoiceSubscription = inv => ref(inv?.subscription) || ref(inv?.parent?.subscription_details?.subscription);
const invoiceMeta = inv => inv.parent?.subscription_details?.metadata || inv.subscription_details?.metadata;
const matchesOrder=(order, ...metadata)=>metadata.every(md=>tagsMatch(md,order));
function referenceTags(tags) {
  return (!tags?.project_id || tags.project_id===PS_SITE) && (!tags?.shipsite_project_id || tags.shipsite_project_id===PS_SITE);
}
function postedEvent(env, event) {
  return !!(env.DB && env.SHIPSITE_PROJECT_ID===PS_SITE && ["preview","production"].includes(env.SHIPSITE_ENVIRONMENT) &&
    event?.livemode===isLive(env) && validId(event.id,"evt") && typeof event.type==="string" &&
    event.data?.object && (event.data.object.livemode==null || event.data.object.livemode===event.livemode) &&
    [event.metadata,event.data.object.metadata,invoiceMeta(event.data.object)].every(referenceTags));
}
const updateRefunds =
 "UPDATE ps_paid_periods AS x SET revoked=1 WHERE x.order_id=? AND EXISTS "+
 "(SELECT 1 FROM ps_refunds f WHERE f.mode=? AND (f.intent=x.intent OR f.charge=x.charge OR f.invoice=x.invoice) "+
 " AND (f.intent IS NULL OR f.intent=x.intent) AND (f.charge IS NULL OR f.charge=x.charge) AND (f.invoice IS NULL OR f.invoice=x.invoice) "+
 " GROUP BY f.cumulative HAVING (f.cumulative=1 AND MAX(f.cents)>=x.cents) OR (f.cumulative=0 AND SUM(f.cents)>=x.cents))";
const recomputeStatus =
 "UPDATE orders AS o SET status=CASE "+
 "WHEN EXISTS (SELECT 1 FROM ps_ended t WHERE t.order_id=o.order_id AND t.mode=o.livemode AND t.subscription=o.stripe_subscription_id) THEN 'canceled' "+
 "WHEN EXISTS (SELECT 1 FROM ps_paid_periods p WHERE p.order_id=o.order_id AND p.revoked=0 AND p.ends_at>unixepoch()) THEN 'active' "+
 "WHEN EXISTS (SELECT 1 FROM ps_paid_periods p WHERE p.order_id=o.order_id AND p.revoked=1) THEN 'refunded' "+
 "ELSE 'expired' END,updated_at=CURRENT_TIMESTAMP WHERE o.order_id=? AND o.livemode=?";
async function refundEvent(event,env) {
  const x=event.data.object, cumulative=event.type==="charge.refunded", mode=Number(isLive(env));
  const amount=cumulative?x.amount_refunded:x.amount;
  const charge=cumulative?x.id:ref(x.charge), intent=ref(x.payment_intent), invoice=ref(x.invoice);
  if (x.currency!=="usd" || !Number.isSafeInteger(amount) || amount<=0 ||
      (cumulative?x.paid!==true||!validId(x.id,"ch")||x.amount<amount:!validId(x.id,"re")||x.status!=="succeeded") ||
      (!charge&&!intent&&!invoice) || (charge&&!validId(charge,"ch")) || (intent&&!validId(intent,"pi")) || (invoice&&!validId(invoice,"in"))) return false;
  const sql=(s,...args)=>env.DB.prepare(s).bind(...args);
  const found=await sql("SELECT x.*,o.livemode,o.tier,o.period,o.user_sub,o.stripe_customer_id FROM ps_paid_periods x JOIN orders o ON x.order_id=o.order_id WHERE x.intent=? OR x.charge=? OR x.invoice=?",intent,charge,invoice).all();
  const row=found.results[0];
  if (found.results.length>1 || (row && (row.livemode!==mode || (intent&&row.intent!==intent) || (charge&&row.charge!==charge)||
      (invoice&&row.invoice!==invoice) || !tagsMatch(x.metadata,row) || (x.customer&&row.stripe_customer_id!==ref(x.customer)) ||
      amount>row.cents || (cumulative && row.cents!==x.amount))))return false;
  const key=cumulative?"c:"+x.id:"r:"+x.id;
  const prior=await sql("SELECT * FROM ps_refunds WHERE refund=?",key).first();
  if(prior && (prior.mode!==mode || prior.intent!==intent || prior.charge!==charge || prior.invoice!==invoice || (!cumulative && prior.cents!==amount)))return false;
  const keep=sql("INSERT INTO ps_refunds(refund,mode,intent,charge,invoice,cents,cumulative) VALUES (?,?,?,?,?,?,?) ON CONFLICT(refund) DO UPDATE SET cents=MAX(cents,excluded.cents) WHERE cumulative=1",
    key,mode,intent,charge,invoice,amount,Number(cumulative));
  if (!row) {
    // Remember early, exactly addressed refunds. Do not acknowledge a grant
    // or cancel a subscription based on a customer or email.
    await keep.run();
    return false;
  }
  const result=await env.DB.batch([keep,sql(updateRefunds,row.order_id,mode),sql(recomputeStatus,row.order_id,mode),
    sql("INSERT OR IGNORE INTO ps_processed VALUES(?,?,?)",event.id,event.type,row.order_id)]);
  return result.every(r=>r.success);
}
async function settlePayment(event,env) {
  const x=event.data.object, type=event.type, mode=Number(isLive(env));
  const checkout=["checkout.session.completed","checkout.session.async_payment_succeeded"].includes(type);
  const paid=["invoice.paid","invoice.payment_succeeded"].includes(type);
  const deleted=["customer.subscription.deleted","customer.subscription.canceled"].includes(type);
  if (!(checkout||paid||deleted))return false;
  const sql=(s,...args)=>env.DB.prepare(s).bind(...args);
  const sub=deleted?x.id:invoiceSubscription(x), customer=ref(x.customer);
  if(!validId(sub,"sub") || !validId(customer,"cus"))return false;
  const meta=invoiceMeta(x), oid=x.metadata?.order_id || meta?.order_id || null;
  const order=await sql("SELECT o.*,c.price,c.cents,c.session_id FROM orders o LEFT JOIN ps_checkout c ON c.order_id=o.order_id "+
    "WHERE o.livemode=? AND (o.order_id=? OR o.stripe_subscription_id=?)",mode,oid,sub).all();
  if(order.results.length!==1)return false;
  const o=order.results[0], key=o.order_id, tier=baseTier(o.tier);
  if (!o.user_sub || tier==="free" || !matchesOrder(o,x.metadata,meta) || (oid && oid!==key) ||
      (o.stripe_customer_id && o.stripe_customer_id!==customer) || (o.stripe_subscription_id && o.stripe_subscription_id!==sub) ||
      (o.stripe_subscription_id!==sub && (!oid || ![x.metadata,meta].some(m=>m?.shipsite_project_id===PS_SITE || m?.project_id===PS_SITE))))return false;
  const stamp=sql("INSERT OR IGNORE INTO ps_processed(event_id,kind,order_id) VALUES(?,?,?)",event.id,type,key);
  const matchSub=sql("UPDATE orders SET stripe_customer_id=COALESCE(stripe_customer_id,?),stripe_subscription_id=COALESCE(stripe_subscription_id,?) "+
    "WHERE order_id=? AND livemode=? AND (stripe_subscription_id IS NULL OR stripe_subscription_id=?) AND (stripe_customer_id IS NULL OR stripe_customer_id=?)",
    customer,sub,key,mode,sub,customer);
  if (deleted) {
    if(x.status!=="canceled")return false;
    const result=await env.DB.batch([matchSub,
      sql("INSERT OR IGNORE INTO ps_ended SELECT stripe_subscription_id,livemode,order_id FROM orders WHERE order_id=? AND stripe_subscription_id=? AND stripe_customer_id=?",key,sub,customer),
      sql(recomputeStatus,key,mode),stamp]);
    return result[0].meta?.changes===1 && result.every(v=>v.success);
  }
  if (!o.session_id || !o.price || !PS_TERMS[tier]?.[o.period])return false;
  if (checkout && (x.id!==o.session_id || x.client_reference_id!==key || x.metadata?.order_id!==key || x.mode!=="subscription" ||
       x.status!=="complete" || x.payment_status!=="paid" || x.currency!=="usd" || x.amount_total!==o.cents))return false;
  const invId=checkout?ref(x.invoice):x.id;
  if(!validId(invId,"in"))return false;
  const inv=checkout ? (typeof x.invoice==="object"?x.invoice:await stripe(env,"invoices/"+invId)) : x;
  const first=inv.billing_reason==="subscription_create";
  const cents=first?o.cents:PS_TERMS[tier][o.period];
  if ((!first && inv.billing_reason!=="subscription_cycle") || (checkout && !first) || (!first && o.stripe_subscription_id!==sub) ||
     inv.id!==invId || inv.livemode!==isLive(env) || inv.status!=="paid" || inv.paid===false || inv.paid_out_of_band ||
     inv.amount_paid!==cents || inv.currency!=="usd" || invoiceSubscription(inv)!==sub ||
     ref(inv.customer)!==customer || !matchesOrder(o,inv.metadata,invoiceMeta(inv)))return false;
  const line=inv.lines?.data?.[0];
  const price=ref(line?.price)||ref(line?.pricing?.price_details?.price);
  const end=line?.period?.end;
  if (inv.lines?.has_more || inv.lines?.data?.length!==1 || price!==o.price || line.quantity!==1 ||
      !Number.isSafeInteger(end) || !Number.isSafeInteger(line.period.start) || end<=line.period.start ||
      end-line.period.start>86400*(o.period==="monthly"?32:367) || !matchesOrder(o,line.metadata))return false;
  const pay=inv.payments?.data?.find(p=>p.status==="paid" && p.payment?.type==="payment_intent")?.payment?.payment_intent;
  const intent=ref(inv.payment_intent)||ref(pay);
  if(!validId(intent,"pi"))return false;
  let charge=ref(inv.charge)||ref(inv.payment_intent?.latest_charge)||ref(pay?.latest_charge);
  if(!charge) {
    const pi=await stripe(env,"payment_intents/"+intent);
    if (pi.livemode!==isLive(env)||pi.status!=="succeeded"||pi.id!==intent||pi.currency!=="usd"||pi.amount_received!==cents||
        ref(pi.customer)!==customer||!tagsMatch(pi.metadata,o))return false;
    charge=ref(pi.latest_charge);
  }
  if(!validId(charge,"ch"))return false;
  const known=await sql("SELECT * FROM ps_paid_periods WHERE invoice=? OR intent=? OR charge=?",invId,intent,charge).all();
  if(known.results.some(v=>v.order_id!==key||v.invoice!==invId||v.intent!==intent||v.charge!==charge||v.cents!==cents||v.ends_at!==end))return false;
  if(first && o.stripe_payment_intent && o.stripe_payment_intent!==intent)return false;
  const results=await env.DB.batch([matchSub,
    sql("INSERT INTO ps_paid_periods(invoice,order_id,intent,charge,cents,ends_at) SELECT ?,order_id,?,?,?,? FROM orders "+
      "WHERE order_id=? AND stripe_customer_id=? AND stripe_subscription_id=? AND livemode=? ON CONFLICT(invoice) DO NOTHING",invId,intent,charge,cents,end,key,customer,sub,mode),
    sql("UPDATE orders SET granted_at=COALESCE(granted_at,CURRENT_TIMESTAMP),stripe_payment_intent=COALESCE(stripe_payment_intent,?) WHERE order_id=? AND stripe_customer_id=? AND stripe_subscription_id=?",intent,key,customer,sub),
    sql(updateRefunds,key,mode),sql(recomputeStatus,key,mode),stamp]);
  return results[0].meta?.changes===1 && results.every(r=>r.success);
}
export async function fulfillStripeEvent(event,env) {
  if (!postedEvent(env,event)) return false;
  await paySchema(env.DB);
  const seen=await env.DB.prepare("SELECT kind FROM ps_processed WHERE event_id=?").bind(event.id).first();
  if(seen) return seen.kind===event.type;
  const earlier=await env.DB.prepare("SELECT event_type FROM shipsite_relay_events WHERE event_id=?").bind(event.id).first();
  if(earlier) return earlier.event_type===event.type;
  return ["charge.refunded","refund.created","refund.updated"].includes(event.type) ?
    refundEvent(event,env) : settlePayment(event,env);
}
async function payWebhook(request,env) {
  if(request.method!=="POST") return json({error:"method_not_allowed"},405);
  const secret=directSecret(env);
  if (!secret || secret.length<32) return json({error:"invalid_signature"},400);
  const body=await request.text();
  if(body.length>1048576)return json({error:"too_large"},413);
  if(!await verifyRelaySignature(request.headers.get("stripe-signature"),body,secret))return json({error:"invalid_signature"},400);
  let event;
  try{event=JSON.parse(body)}catch{return json({error:"invalid_json"},400)}
  if(!postedEvent(env,event))return json({error:"unmatched_delivery"},403);
  try{
    return await fulfillStripeEvent(event,env)?json({received:true}):json({error:"unconfirmed"},422);
  }catch{return json({error:"retry_delivery"},503)}
}

// --- Tool data --------------------------------------------------------------

async function phraseAccess(request,env) {
  const auth=await requirePaid(request,env);
  if(auth.error)return auth;
  const from=request.headers.get("origin"), u=new URL(request.url);
  const identity=await sha256Hex(PS_SITE+"/"+planMode(env)+"/"+auth.session.id);
  if ((from && from!==u.origin) || request.headers.get("sec-fetch-site")==="cross-site" ||
     request.headers.get("x-shortener-account")!==identity) return {error:json({error:"account_changed"},403)};
  return auth;
}
async function phrasesList(request,env) {
  const access=await phraseAccess(request,env);
  if(access.error)return access.error;
  const db=env.DB, key=access.session.id;
  const rows=await db.prepare("SELECT id, original, replacement, created_at FROM phrases WHERE session_id=? ORDER BY id ASC").bind(key).all();
  return json({phrases:rows.results||[]},200,{"cache-control":"no-store"});
}
async function phrasesAdd(request,env) {
  const access=await phraseAccess(request,env);
  if(access.error)return access.error;
  if (!(request.headers.get("content-type")||"").toLowerCase().startsWith("application/json"))return json({error:"json_required"},415);
  const body=await request.json().catch(()=>null);
  const original=typeof body?.original==="string"?body.original.trim():"";
  const replacement=typeof body?.replacement==="string"?body.replacement.trim():"";
  if(!original||!replacement||original===replacement||original.length>200||replacement.length>200||/[\0\r\n]/.test(original+replacement))return json({error:"invalid_phrase"},400);
  const limit=tierLimits(access.session.tier).phraseLimit, key=access.session.id;
  const res=await env.DB.prepare("INSERT INTO phrases(session_id,original,replacement,created_at) SELECT ?,?,?,? WHERE (SELECT count(*) FROM phrases WHERE session_id=?)<? AND NOT EXISTS(SELECT 1 FROM phrases WHERE session_id=? AND original=?)")
    .bind(key,original,replacement,new Date().toISOString(),key,limit,key,original).run();
  if(res.meta?.changes!==1)return json({error:"phrase_limit_or_duplicate",limit},409);
  return json({id:res.meta.last_row_id});
}
async function phrasesDelete(request,env,url) {
  const access=await phraseAccess(request,env);
  if(access.error)return access.error;
  const match=/^\/api\/tools\/phrases\/([1-9]\d*)$/.exec(url.pathname);
  if (!match||!Number.isSafeInteger(Number(match[1])))return json({error:"invalid_id"},400);
  const res=await env.DB.prepare("DELETE FROM phrases WHERE id=? AND session_id=?").bind(Number(match[1]),access.session.id).run();
  if(res.meta?.changes!==1)return json({error:"not_found"},404);
  return json({deleted:true});
}

async function batchCreate(request, env) {
  const paid = await requirePaid(request, env);
  if (paid.error) return paid.error;
  // A batch runs locally. A job in the database could never finish, and
  // uploading documents would break the on-device promise.
  return json({ error: "local_processing_only", batchLimit:tierLimits(paid.session.tier).batchLimit }, 409);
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
    "CREATE TABLE IF NOT EXISTS shipsite_contact_messages (id TEXT PRIMARY KEY, path TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL)",
  ).run();
  const id = "msg_" + Array.from(crypto.getRandomValues(new Uint8Array(8))).map((b) => b.toString(16).padStart(2, "0")).join("");
  const path = String(body.page || "/contact/").slice(0, 200);
  const payload = JSON.stringify({
    name: String(body.name || "").slice(0, 200),
    email,
    message,
  });
  const createdAt = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(id, path, payload, createdAt)
    .run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS contacts (email TEXT, message TEXT, created_at TEXT)",
  ).run();
  await env.DB.prepare(
    "INSERT INTO contacts (email, message, created_at) VALUES (?, ?, ?)",
  )
    .bind(email, message, createdAt)
    .run();
  return json({ ok: true, stored: true });
}

// --- Router -----------------------------------------------------------------

export async function handleApi(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/api";
  const seg = path.split("/").slice(1); // ["api", ...]
  try {
    if (/^\/api\/(auth|pay|tools)(?:\/|$)/.test(path) && !siteContext(request,env))return json({error:"site_mismatch"},403);
    if (path === "/api/auth/config") return authConfig(env);
    if (path === "/api/auth/google/start") return googleStart(request, env, url);
    if (path === "/api/auth/google/callback") return await googleCallback(request, env, url);
    if (path === "/api/auth/me") return await authMe(request, env);
    if (path === "/api/auth/logout") return await authLogout(request, env);
    if (path === "/api/pay/status") return json(payStatus(request,env));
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
