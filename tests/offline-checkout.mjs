// Offline checkout harness: exercises /api/pay/checkout against a mocked
// Stripe provider with no network. Reads .shipsite/plan/offline-checkout.json;
// when its `plans` list is empty only the rejection cases run (the spec:
// "Empty or missing plans allow rejection tests only").
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { handleApi } from "../backend/api.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const planPath = join(here, "..", ".shipsite", "plan", "offline-checkout.json");
let offline = { plans: [], reject: [] };
try {
  offline = JSON.parse(readFileSync(planPath, "utf8"));
} catch {
  // Missing file: rejection tests only.
}

const PRICE = {
  "pro:monthly": "price_pro_monthly",
  "pro:yearly": "price_pro_yearly",
  "studio:monthly": "price_studio_monthly",
  "studio:yearly": "price_studio_yearly",
};

function priceVar(key) {
  const [plan, period] = key.split(":");
  return `PAYMENT_PRICE_${plan.toUpperCase()}_${period.toUpperCase()}`;
}

function envWith(overrides = {}) {
  const base = {
    SHIPSITE_ENVIRONMENT: "test",
    PAYMENT_TEST_SECRET_KEY: "sk_test_offline",
    PAYMENT_SECRET_KEY: "sk_live_offline",
    SHIPSITE_PROJECT_ID: "proj_offline",
  };
  for (const [k, v] of Object.entries(PRICE)) base[priceVar(k)] = v;
  return { ...base, ...overrides };
}

// Mock Stripe: capture every request, answer with a canned session.
const captured = [];
const realFetch = globalThis.fetch;
function installMock() {
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    captured.push({ url, init });
    if (url.includes("/v1/coupons")) {
      return new Response(JSON.stringify({ id: "shipsite_pro_intro" }), { status: 200 });
    }
    if (url.includes("/v1/checkout/sessions")) {
      return new Response(JSON.stringify({ url: "https://checkout.stripe.com/pay/test", id: "cs_test_offline" }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };
}
function restoreFetch() {
  globalThis.fetch = realFetch;
}

function request(path) {
  return new Request(`https://example.com${path}`, {
    method: "GET",
    headers: { origin: "https://example.com" },
  });
}

async function runCheckout(path, env) {
  captured.length = 0;
  installMock();
  try {
    const url = new URL(`https://example.com${path}`);
    const res = await handleApi(request(path), env, url);
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { status: res.status, body, captured: [...captured] };
  } finally {
    restoreFetch();
  }
}

let failures = 0;
function assert(cond, msg) {
  if (cond) {
    console.log("  ok   " + msg);
  } else {
    failures += 1;
    console.error("  FAIL " + msg);
  }
}

// --- Positive mapping (only when the plan defines enabled plans) -----------
const plans = Array.isArray(offline.plans) ? offline.plans : [];
if (plans.length === 0) {
  console.log("offline-checkout.json has no enabled plans: rejection cases only.\n");
} else {
  console.log("Enabled plan mapping:");
  for (const p of plans) {
    const period = p.period || "monthly";
    const tierId = period === "yearly" ? `${p.id}-annual` : p.id;
    const path = `/api/pay/checkout?plan=${tierId}${p.offer ? `&offer=${p.offer}` : ""}`;
    const { status, body, captured: reqs } = await runCheckout(path, envWith());
    assert(status === 200, `${tierId} -> 200`);
    assert(body && typeof body.url === "string", `${tierId} -> hosted checkout url`);
    const session = reqs.find((r) => r.url.includes("/v1/checkout/sessions"));
    assert(Boolean(session), `${tierId} -> one checkout session request`);
    if (session) {
      const params = new URLSearchParams(session.init?.body || "");
      assert(params.get("line_items[0][price]") === PRICE[`${p.id}:${period}`], `${tierId} -> price ${PRICE[`${p.id}:${period}`]}`);
      assert(params.get("subscription_data[metadata][shipsite_tier_id]") === tierId, `${tierId} -> tier id metadata`);
      if (p.offer) {
        assert(params.get("subscription_data[discounts][0][coupon]") === `shipsite_${p.offer}`, `${tierId} -> intro coupon shipsite_${p.offer}`);
      }
    }
  }
  console.log("");
}

// --- Rejection cases (always) ---------------------------------------------
console.log("Rejection cases:");
{
  const { status, body, captured: reqs } = await runCheckout("/api/pay/checkout?plan=unknown", envWith());
  assert(status === 503, "unknown_plan -> 503");
  assert(body && body.error === "checkout_not_available", "unknown_plan -> checkout_not_available");
  assert(reqs.length === 0, "unknown_plan -> no provider request");
}
{
  const { status, body, captured: reqs } = await runCheckout("/api/pay/checkout?plan=pro&period=hourly", envWith());
  assert(status === 503, "wrong_interval -> 503");
  assert(body && body.error === "checkout_not_available", "wrong_interval -> checkout_not_available");
  assert(reqs.length === 0, "wrong_interval -> no provider request");
}
{
  const { status, body, captured: reqs } = await runCheckout("/api/pay/checkout?plan=pro", envWith({ PAYMENT_PRICE_PRO_MONTHLY: undefined }));
  assert(status === 503, "missing_price -> 503");
  assert(body && body.error === "checkout_not_available", "missing_price -> checkout_not_available");
  assert(reqs.length === 0, "missing_price -> no provider request");
}

console.log("");
if (failures > 0) {
  console.error(`${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("All offline checkout assertions passed.");
