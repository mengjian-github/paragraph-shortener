# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-26 · Keep the approved Pro and Studio prices, existing subscriptions and the site login unchanged. — owner's words: "Preserve the approved Pro and Studio prices, existing subscriptions and the site login." — why: The operator wants the approved commercial setup preserved while fixing the stale results. (from owner)
- 2026-12-26 · After sign-in, plan and term selection, local batch downloads, private history, saved phrases, verified fulfillment and refunds must all be checked working. — owner's words: "Check sign-in return, plan and term selection, local batch downloads, private history, saved phrases, verified fulfillment, refunds and safe behavior when billing is unavailable." — examples, not rules: sign-in return; plan and term selection; local batch downloads; private history — why: The operator listed these flows as things to verify while fixing the site. (from owner)

## Never do
_(none yet)_

## Product decisions
- 2026-12-26 · Maker chose build_backend: In backend/api.mjs, every outbound fetch that currently sets redirect:"error" must instead use redirect:"manual" and explicitly reject any 3xx response (status — why: The check's single remaining finding is in backend/api.mjs — a server route/handler file — so the layer is build_backend, not build (pages), plan, copy or design. The earlier build decision cleared the six TypeScript errors: the check now r (from run_bedf2bd8-55f)
- 2026-12-23 · Maker chose build: The build check fails on TypeScript type errors only — clear all six so `next build` completes and the version can deploy, without removing any designed behavio — why: The version was never deployed because `next build` fails type checking with six concrete TypeScript errors (the check's excerpt lists all of them). This is a code defect in the built pages — the layer is build, not plan, copy or design: th (from run_4927d697-c02)
- 2026-12-23 · 首页首屏草稿已定稿存档（四态：空/就绪/运行中/结果；深矿物青 #0D5B56 场 + 暖白两态展开工作台，青色删除线 diff + Restore），aesthetic_direction 统一为 "Proofreader's teal strike on warm proof paper"；渲染受 owner_browser_unavailable:cloud_browser_held 阻断未执行。 — why: 契约 check_design 全字段 passed、self_check_draft 无阻断项；站长本月云浏览器小时已用尽，render_draft 本阶段无法运行，草稿需待站长启用后按 states "ready,working,result"（edits-only）渲染，勿重新起草。 (from run_7bfe215a-eff-design)

## Open issues
- 2026-12-31 · No server-side trial_task settlement exists on this site and none can be recorded honestly: shortening runs client-side, payments are subscriptions with no per-job entitlement reservation/packs/cost meter, the plan defin — why: A repair task asked for trial_task rows in shipsite_events with access/outcome/cost_micros/allowance/hit/covered_from; all source tables (sessions/phrases/batches/exports/orders/grants) confirm no such settlement data exists, so the gap was reported instead of (from run_27ad1bdd-c60)
- 2026-12-27 · Turning on live Stripe payments is paused on the platform's shared payment gateway setup: the gateway address the live-payments checklist asks us to test (owner-payments-f85d35b0) does not know this project (probe return — why: The task forbids changing live payment keys, products or checkout flags before the signed gateway test answers 204, and forbids us from editing shared gateways or webhook endpoints. (from run_67831ed5-a7c)
- 2026-12-27 · Live payments on paragraphshortener.com still gated at relay probe (2026-12-27): platform replaced dead owner-payments-f85d35b0 gateway with shipsite-stripe-gw-06e55b633481.xjtumj.workers.dev (live endpoint we_1UqHeCGILe — why: Task forbids any write (production PAYMENT_* secrets, live catalog, PAYMENT_RELAY_VERIFIED) before the signed probe returns 204 with X-Shipsite-Relay-Host; check_site_setup live findings (keysBound=false, 4 missing prices) are the engineer's work that stays bl (from run_67831ed5-a7c)
- 2026-12-26 · Live payments on paragraphshortener.com blocked at relay probe: POST https://owner-payments-f85d35b0.xjtumj.workers.dev/stripe/probe/prj_13ee1b7e-607?host=paragraphshortener.com returns 403 (content-length 0) and wrangle — why: Task forbids any write (catalog, secrets, PAYMENT_RELAY_VERIFIED) before the signed probe returns 204 with X-Shipsite-Relay-Host; SHIPSITE_SECRET_OWNER_RELAY_SECRET is absent from the run env so a caller-signed probe is impossible too. (from run_b4aa80d5-e7a)
- 2026-12-23 · Home first-screen draft (/, four tool states: empty/ready/working/result) is stored via self_check_draft but not yet rendered — owner's cloud browser is held (cloud_browser_held), render_draft cannot run this stage; next — why: render_draft returned owner_browser_unavailable:cloud_browser_held on 2026-12 turn 2; the stage instruction says carry on with check_design and hand the stored draft on. (from run_7bfe215a-eff-design)

## Lessons
_(none yet)_
