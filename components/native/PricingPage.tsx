"use client";

import { useEffect, useState } from "react";
import { SiteHeader, SiteFooter, usePlan } from "@/components/site/SiteChrome";
import { Prose, renderInline } from "@/components/site/Prose";
import siteConfigJson from "@/lib/site-config.json";
import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";

const pricingRoute = (siteConfigJson as unknown as {routes?: Array<{path: string; lastModified?: string}>}).routes?.find((r) => r.path === "/pricing/");
const pricingLastUpdated = pricingRoute?.lastModified;

type Props = { content: PageContent };

type PlanCard = {
  key: string;
  name: string;
  price: string;
  priceNote: string;
  body: string;
  cta: string;
  href: string;
  tier: string;
  period?: "monthly" | "yearly";
  offer?: string;
  comparePrice?: string;
  featured?: boolean;
};

// The checkout address is /api/pay/checkout?plan=<tier id>; the tier id
// carries the period (pro / pro-annual / studio / studio-annual), matching the
// payment platform's shipsite_tier_id. A live offer adds &offer=<offer id>.
function tierIdFor(tier: string, period?: "monthly" | "yearly") {
  return period === "yearly" ? `${tier}-annual` : tier;
}

function checkoutHref(tier: string, period?: "monthly" | "yearly", offer?: string) {
  const id = tierIdFor(tier, period);
  return `/api/pay/checkout?plan=${id}${offer ? `&offer=${offer}` : ""}`;
}

function PlanCardView({ card, setPeriod, available, active, waiting }: {
  card: PlanCard; setPeriod:"monthly"|"yearly"; available:boolean; active:boolean; waiting:boolean
}) {
  const visible = !card.period || card.period === setPeriod;
  return (
    <article
      className={`ps-plan-card${card.featured ? " ps-plan-card-featured" : ""}`}
      data-period={card.period ?? "both"}
      data-billing={card.period==="yearly"?"year":card.period==="monthly"?"month":"both"}
      hidden={!visible}
      aria-hidden={!visible}
    >
      <h2 className="ps-plan-name">{card.name}</h2>
      {card.featured&&<span className="ps-tier-label">Recommended</span>}
      <p className="ps-plan-price">
        {card.price}
        {card.comparePrice ? <> <s className="ps-plan-price-was">{card.comparePrice}</s></> : null}
      </p>
      <p className="ps-plan-note">{card.priceNote}</p>
      <div className="ps-plan-body">
        <Prose text={card.body} />
      </div>
      {card.tier === "free" ? (
        <a
          className="ps-btn ps-btn-primary ps-plan-cta"
          href={card.href}
          rel="nofollow"
          data-shipsite-cta
          data-shipsite-moment="page"
        >
          {card.cta}
        </a>
      ) : active ? (
        <a className="ps-btn ps-btn-primary ps-plan-cta" href="/#batch">Open workspace</a>
      ) : (
        <a
          className="ps-btn ps-btn-primary ps-plan-cta"
          href={card.href}
          rel="nofollow"
          data-shipsite-checkout=""
          data-product={tierIdFor(card.tier, card.period)}
          data-shipsite-cta=""
          data-shipsite-moment="page"
          data-shipsite-offer={card.offer}
          data-offer={card.offer}
          aria-disabled={!available || undefined}
          data-checkout-disabled={!available ? "true" : undefined}
          onClick={(e) => { if (!available) e.preventDefault(); }}
        >
          {card.cta}
        </a>
      )}
    </article>
  );
}

export default function PricingPage({ content }: Props) {
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");

  const {terms,failed}=usePlan(true);
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    const query=new URLSearchParams(location.search);
    const key=query.get("checkout") ?? "";
    if(["pro-annual","studio-annual"].includes(query.get("plan")??""))setPeriod("yearly");
    const notes:Record<string,string>={
      confirm:"Review your price and billing period before continuing.",
      cancelled:"Checkout was cancelled.",
      pending:"Still waiting for a verified payment. Check again later before trying another payment.",
      unconfirmed:"We could not confirm your payment. Please check your subscription before trying again.",
      confirmed:"Payment confirmed. Your workspace is ready.",
      offer_used:"Your first-month discount has already been used. Review the regular price below.",
      offer_unavailable:"The first-month offer cannot be verified. Checkout has been paused.",
      sign_in:"Sign in to manage an existing subscription.",
      portal_unavailable:"Subscription management is unavailable right now. Please contact support.",
      already_subscribed:"You already have a plan. Manage it below.",
      checkout_pending:"A checkout is still being processed. Check your account before trying again."
    };
    setNotice(Object.hasOwn(notes,key)?notes[key]:key?"We could not open checkout. You can still use the free tool.":"");
  },[]);
  const cards: PlanCard[] = [
    {
      key: "free",
      name: "Free",
      price: "$0",
      priceNote: "forever",
      body: "Full compression with every target setting (percent or exact words or characters), the marked diff with restore and undo changes, and copy or download TXT. One document per run, no saved phrase lists.",
      cta: "Start shortening",
      href: "/#tool",
      tier: "free",
    },
    {
      key: "pro-monthly",
      name: "Pro",
      price: "$3.50",
      comparePrice: "$7",
      priceNote: "then $7/mo",
      body: "For writers compressing several pieces a week: batch compression of up to 10 documents per run, custom phrase lists of up to 200 replacement rules, and priority queue ahead of free users.",
      cta: "Get Pro",
      href: checkoutHref("pro", "monthly", "pro-intro"),
      tier: "pro",
      period: "monthly",
      offer: "pro-intro",
      featured: true,
    },
    {
      key: "pro-yearly",
      name: "Pro",
      price: "$5.83/mo",
      priceNote: "billed $70 yearly · 17% under the monthly price",
      body: "Same limits as Pro monthly — 10 documents per run, 200 saved phrase rules, local priority where supported — paid once for the year.",
      cta: "Get Pro yearly",
      href: checkoutHref("pro", "yearly"),
      tier: "pro",
      period: "yearly",
    },
    {
      key: "studio-monthly",
      name: "Studio",
      price: "$12",
      priceNote: "first month $6, then $12/mo",
      body: "For high-volume writers, editors and small studios: up to 30 documents per run, phrase lists of up to 1,000 replacement rules, higher local priority on supported browsers, and optional export history saved locally for 90 days.",
      cta: "Get Studio",
      href: checkoutHref("studio", "monthly", "studio-intro"),
      tier: "studio",
      period: "monthly",
      offer: "studio-intro",
    },
    {
      key: "studio-yearly",
      name: "Studio",
      price: "$10/mo",
      priceNote: "billed $120 yearly · 17% under the monthly price",
      body: "Same limits as Studio monthly — 30 documents per run, 1,000 saved phrase rules, local export history for 90 days — paid once for the year.",
      cta: "Get Studio yearly",
      href: checkoutHref("studio", "yearly"),
      tier: "studio",
      period: "yearly",
    },
  ];

  const waiting=!failed&&!terms;
  const available=terms?.checkoutReady===true && !terms.subscription;
  const table = content.sections.find((s) => s.id === "comparison")?.table;

  return (
    <>
      <SiteHeader config={siteConfigJson as unknown as SiteConfig} />
      <main id="main" className="ps-pricing">
        <header className="ps-page-head">
          <h1>{content.h1}</h1>
          {content.description ? <p className="ps-page-lede">{content.description}</p> : null}
          {pricingLastUpdated ? (
            <p className="ps-updated">
              Last updated{" "}
              <time dateTime={pricingLastUpdated}>
                {new Date(pricingLastUpdated + "T00:00:00Z").toLocaleDateString("en-GB", {day: "numeric", month: "long", year: "numeric", timeZone: "UTC"})}
              </time>.
            </p>
          ) : null}
        </header>

        {notice&&<p role="status" className="ps-plan-status">{notice}</p>}
        {!available&&!waiting&&<p className="ps-plan-status" data-sales-state="">
          {terms?.subscription?"Your "+(terms.tier==="studio"?"Studio":"Pro")+" plan is active.":failed?"We could not confirm plan availability. The free tool is still available.":"New subscriptions are unavailable. You can still shorten and download one document for free."}
        </p>}
        <div className="ps-period-toggle" role="group" aria-label="Billing period">
          <button
            type="button"
            aria-pressed={period === "monthly"}
            onClick={() => setPeriod("monthly")}
          >
            Monthly
          </button>
          <button
            type="button"
            aria-pressed={period === "yearly"}
            onClick={() => setPeriod("yearly")}
          >
            Yearly
          </button>
        </div>
        <p className="ps-period-note">
          {period === "monthly"
            ? (terms?.returning ? "Monthly subscriptions renew until cancelled." : "New customers save 50% on their first month. Cancel any time.")
            : "Yearly plans bill once and work out about 17% cheaper."}
        </p>

        <div className="ps-plan-grid">
          {cards.map((card) => (
            <PlanCardView key={card.key} setPeriod={period} available={available} waiting={waiting} active={!!terms?.subscription}
              card={terms?.returning && card.period==="monthly" ? {...card,offer:undefined,priceNote:"per month",href:checkoutHref(card.tier,"monthly")} : card} />
          ))}
        </div>
        <p className="ps-plan-status">
          Already subscribed? <a data-shipsite-billing-portal="true" rel="nofollow" href="/api/pay/portal">Manage or cancel your subscription</a>.{" "}
          <a href="/contact/">Get help</a>
        </p>

        {/* One worked sample, placed first after the plans: the original and the
            tool's own shortened version side by side with both word counts, so a
            buyer can verify the result on the free plan before anything is paid. */}
        <section id="example" className="ps-pricing-section">
          <div className="ps-fig" data-fig="plan-sample">
            <figure className="ps-sample">
              <div className="ps-sample-head">
                <span className="ps-sample-label">Original</span>
                <span className="ps-sample-count">69 words</span>
              </div>
              <p className="ps-sample-text">
                At this point in time, in spite of the fact that the committee had a
                large number of concerns, it decided in order to keep the project
                moving that it would utilize the sealed log, and the vast majority of
                members agreed that due to the fact that funding was secure, each and
                every entry in the process of being made by hand could commence in the
                near future.
              </p>
              <div className="ps-sample-head">
                <span className="ps-sample-label">Shortened, 25% cut</span>
                <span className="ps-sample-count">43 words</span>
              </div>
              <p className="ps-sample-text">
                At this point in time, although the committee had many concerns, it
                decided to keep the project moving that it would use the sealed log,
                and most members agreed that because funding was secure, every entry
                being made by hand could start soon.
              </p>
              <figcaption className="ps-fig-caption">
                Produced by the same engine the free tool runs in your browser — paste
                the original above, pick 25%, and you get the shortened text below it,
                word for word. Every replacement keeps grammar, names, numbers and
                quotes untouched. Free plan, no account needed.
              </figcaption>
            </figure>
            <div className="ps-fig-track" aria-hidden="true">
              <div className="ps-fig-cut" style={{ width: "38%" }}></div>
              <div className="ps-fig-kept" style={{ width: "62%" }}></div>
            </div>
          </div>
        </section>

        <section id="comparison" className="ps-pricing-section">
          {table ? (
            <h2>{content.sections.find((s) => s.id === "comparison")?.title ?? null}</h2>
          ) : null}
          <p className="ps-section-p">
            {content.sections.find((s) => s.id === "comparison")?.body}
          </p>
          {table ? (
            <div className="ps-table-wrap ss-scroll">
              <table className="ps-table">
                <caption className="ps-table-caption">{table.caption}</caption>
                <thead>
                  <tr>
                    {table.columns.map((col) => (
                      <th key={col} scope="col">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.cells[0]}>
                      {row.cells.map((cell, i) =>
                        i === 0 ? (
                          <th
                            key={i}
                            scope="row"
                            data-long={row.cells[0] === "Saved phrase rules" ? "true" : undefined}
                          >
                            {cell}
                          </th>
                        ) : (
                          <td key={i}>{cell}</td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>

        {(content.sections ?? [])
          .filter((s) => s.id !== "comparison" && s.id !== "faq")
          .map((section) => (
            <section key={section.id} id={section.id} className="ps-pricing-section">
              <h2>{section.title}</h2>
              <Prose text={section.body} />
            </section>
          ))}

        <section id="faq" className="ps-pricing-section">
          <h2>{content.sections.find((s) => s.id === "faq")?.title}</h2>
          <p className="ps-section-p">{content.sections.find((s) => s.id === "faq")?.body}</p>
          {(content.faq ?? []).map((entry) => (
            <details key={entry.question} className="ps-faq-entry">
              <summary>{entry.question}</summary>
              <p>{renderInline(entry.answer)}</p>
            </details>
          ))}
        </section>
      </main>
      <SiteFooter config={siteConfigJson as unknown as SiteConfig} />
    </>
  );
}
