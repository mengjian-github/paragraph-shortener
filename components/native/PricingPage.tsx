"use client";

import { useState } from "react";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Prose, renderInline } from "@/components/site/Prose";
import siteConfigJson from "@/lib/site-config.json";
import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";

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
  featured?: boolean;
};

function checkoutHref(tier: string, period: "monthly" | "yearly", offer?: string) {
  return `/api/pay/checkout?plan=${tier}&period=${period}${offer ? `&offer=${offer}` : ""}`;
}

function PlanCardView({ card, setPeriod }: { card: PlanCard; setPeriod: "monthly" | "yearly" }) {
  const visible = !card.period || card.period === setPeriod;
  return (
    <article
      className={`ps-plan-card${card.featured ? " ps-plan-card-featured" : ""}`}
      data-period={card.period ?? "both"}
      hidden={!visible}
      aria-hidden={!visible}
    >
      <h2 className="ps-plan-name">{card.name}</h2>
      <p className="ps-plan-price">{card.price}</p>
        <p className="ps-plan-note">{card.priceNote}</p>
      <div className="ps-plan-body">
        <Prose text={card.body} />
      </div>
      {/* Free-first: only the free tier has a working action. Paid plans are
          announced as coming soon — no checkout link, no disabled button that
          looks pressable. */}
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
      ) : (
        <span className="ps-plan-cta ps-plan-coming">Coming soon</span>
      )}
    </article>
  );
}

export default function PricingPage({ content }: Props) {
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");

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
      price: "$7",
      priceNote: "first month $3.50, then $7/mo",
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
      priceNote: "billed $70 yearly · save 17%",
      body: "Same limits as Pro monthly — 10 documents per run, 200 saved phrase rules, priority queue — paid once for the year.",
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
      body: "For high-volume writers, editors and small studios: up to 30 documents per run, phrase lists of up to 1,000 replacement rules, higher priority queue, and export history kept for 90 days.",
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
      priceNote: "billed $120 yearly · save 17%",
      body: "Same limits as Studio monthly — 30 documents per run, 1,000 saved phrase rules, export history kept 90 days — paid once for the year.",
      cta: "Get Studio yearly",
      href: checkoutHref("studio", "yearly"),
      tier: "studio",
      period: "yearly",
    },
  ];

  const table = content.sections.find((s) => s.id === "comparison")?.table;

  return (
    <>
      <SiteHeader config={siteConfigJson as unknown as SiteConfig} />
      <main id="main" className="ps-pricing">
        <header className="ps-page-head">
          <h1>{content.h1}</h1>
          {content.description ? <p className="ps-page-lede">{content.description}</p> : null}
        </header>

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
            ? "New customers pay half for the first month on both monthly plans."
            : "Yearly plans bill once and work out about 17% cheaper."}
        </p>

        <div className="ps-plan-grid">
          {cards.map((card) => (
            <PlanCardView key={card.key} card={card} setPeriod={period} />
          ))}
        </div>

        <section id="comparison" className="ps-pricing-section">
          <div className="ps-fig" data-fig="plan-limits">
            <div className="ps-fig-body">
              <div className="ps-fig-bar">
                <span>Original</span>
                <span>92 words</span>
              </div>
              <div className="ps-fig-track">
                <div className="ps-fig-cut" style={{ width: "61%" }} aria-hidden="true"></div>
                <div className="ps-fig-kept" style={{ width: "39%" }} aria-hidden="true"></div>
              </div>
              <div className="ps-fig-bar">
                <span>Shortened</span>
                <span>36 words</span>
              </div>
              <p className="ps-fig-caption">Target hit, meaning kept — every cut marked and restorable.</p>
            </div>
          </figure>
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
          .filter((s) => s.id !== "comparison")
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
