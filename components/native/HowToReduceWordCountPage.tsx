import contentJson from "@/content/how-to-reduce-word-count.json";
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
const LAST_UPDATED = "2026-12-29";

/** The frozen copy marks emphasis with **bold** runs; renderInline only
 *  knows links, so the bold runs are lifted out first and the rest of the
 *  segment handed to it. */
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

/** The guide's copy is frozen markdown: **bold** runs, "> " quote lines,
 *  [label](/path/) links and blank-line paragraphs. Rendered here so no
 *  markup is printed literally; one helper, same look as the rest of the
 *  page's body text. */
function renderBody(text: string): ReactNode[] {
  const paragraphs = withDate(text).split(/\n\n+/);
  return paragraphs.map((raw, i) => {
    const quote = raw.trimStart().startsWith("> ");
    const clean = quote ? raw.replace(/^[ \t]*>[ \t]?/gm, "") : raw;
    const lines = clean.split("\n").map((line, j) => (
      <p key={j}>{renderGuideInline(line)}</p>
    ));
    return quote ? (
      <blockquote key={i} className="ps-guide-quote">{lines}</blockquote>
    ) : (
      <Fragment key={i}>{lines}</Fragment>
    );
  });
}

export default function HowToReduceWordCountPage() {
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
              {section.body ? section.body.includes("\n\n") || section.body.includes("> ") ? (
                renderBody(section.body)
              ) : (
                <p> {renderGuideInline(withDate(section.body))}</p>
              ) : null}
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
        </div>
      </main>
      <SiteFooter config={siteConfig} />
    </>
  );
}
