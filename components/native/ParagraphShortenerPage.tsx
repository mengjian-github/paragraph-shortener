import contentJson from "@/content/paragraph-shortener.json";
import siteConfigJson from "@/lib/site-config.json";
import { uiStringsFor } from "@/lib/ui-strings";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { renderInline } from "@/components/site/Prose";
import ShortenerTool from "./ShortenerTool";
import { Fragment, type ReactNode } from "react";
import type { SiteConfig } from "@/lib/site-config";

type Item = { title: string; body: string };
type Section = {
  id: string;
  title: string;
  body: string;
  items?: Item[];
};
type Faq = { question: string; answer: string };

type Cta = { label: string; href: string; primary?: boolean };
const page = contentJson as unknown as {
  h1: string;
  heroText?: string;
  ctas?: Cta[];
  sections: Section[];
  faq: Faq[];
};

const siteConfig = siteConfigJson as unknown as SiteConfig;
const t = uiStringsFor((siteConfigJson as { language?: string }).language ?? "en");

/** The route's own lastModified from lib/site-config.json — the content's
 *  date, shown where the copy asks for it and used by the sitemap; never
 *  the build time. */
const LAST_UPDATED = "2026-12-30";

/** Frozen copy marks emphasis with **bold** runs; renderInline only knows
 *  links, so bold runs are lifted out first and the rest handed to it. */
function renderGuideInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  const BOLD = /\*\*([^*]+)\*\*/g;
  let m: RegExpExecArray | null;
  while ((m = BOLD.exec(text)) !== null) {
    if (m.index > last) out.push(...renderInline(text.slice(last, m.index)));
    out.push(<strong key={`b${key++}`}>{renderInline(m[1])}</strong>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(...renderInline(text.slice(last)));
  return out;
}

/** Frozen copy says "publication date" where the route's date belongs;
 *  the date is filled in at render, the words stay as written. */
function withDate(text: string) {
  return text.replace(/publication date/g, LAST_UPDATED);
}

export default function ParagraphShortenerPage() {
  const lede = page.heroText ?? page.sections[0]?.body ?? "";
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main">
        <div className="ps-hero-field">
          <div className="ps-hero-inner">
            <h1 className="ps-hero-title">{page.h1}</h1>
            <p className="ps-scope-row">
              <span className="ps-scope-current">Preset: paragraph scope</span>
              <a className="ps-scope-switch" href="/sentence-shortener/">
                Switch to sentence scope
              </a>
            </p>
            <ShortenerTool t={t} />
          </div>
        </div>
        <div className="ps-body">
          <p className="ps-intro"> {renderGuideInline(withDate(lede))}</p>
          <p className="ps-guide-cta">
            {(page.ctas ?? [])
              .filter((cta) => cta.primary)
              .map((cta) => (
                <a key={cta.href} className="ps-btn ps-btn-primary" href={cta.href}>
                  {cta.label}
                </a>
              ))}
          </p>
          <p className="ps-guide-revised">
            Last updated: <time dateTime={LAST_UPDATED}>{LAST_UPDATED}</time>
          </p>
          {page.sections.map((section) => (
            <section key={section.id} id={section.id} className="ps-section">
              <h2>{section.title}</h2>
              {section.body ? <p> {renderGuideInline(withDate(section.body))}</p> : null}
              {section.items && section.items.length > 0 ? (
                <div className="ps-plan-grid">
                  {section.items.map((item) => (
                    <div key={item.title} className="ps-plan-card">
                      <h3>{item.title}</h3>
                      <p> {renderGuideInline(withDate(item.body))}</p>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ))}
          <section id="faq" className="ps-section">
            <h2>Frequently asked questions</h2>
            {page.faq.map((entry) => (
              <details key={entry.question} className="ps-faq-entry">
                <summary>{entry.question}</summary>
                <p> {renderGuideInline(withDate(entry.answer))}</p>
              </details>
            ))}
          </section>
          <section id="related" className="ps-section">
            <h2>Related reading</h2>
            <p>
              Ready to shorten a paragraph of your own? Open the{" "}
              <a href="/">paragraph shortener tool</a> on the homepage and paste a
              copy of your draft. Working on one long sentence inside an
              otherwise fine passage? The{" "}
              <a href="/sentence-shortener/">sentence shortener</a> handles a
              single line at a time.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter config={siteConfig} />
    </>
  );
}
