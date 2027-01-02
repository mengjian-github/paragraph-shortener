import contentJson from "@/content/sentence-shortener.json";
import siteConfigJson from "@/lib/site-config.json";
import { uiStringsFor } from "@/lib/ui-strings";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Prose, renderInline } from "@/components/site/Prose";
import ShortenerTool from "./ShortenerTool";
import type { SiteConfig } from "@/lib/site-config";

const siteConfig = siteConfigJson as unknown as { language: string };
const t = uiStringsFor(siteConfig.language ?? "en");

type Item = { title: string; body: string };
type Section = {
  id: string;
  title: string;
  body: string;
  items?: Item[];
};
type Faq = { question: string; answer: string };

const page = contentJson as unknown as {
  h1: string;
  heroText?: string;
  sections: Section[];
  faq: Faq[];
};

/** The route's own lastModified from lib/site-config.json — the content's
 *  date, shown where the copy asks for it and used by the sitemap; never
 *  the build time. */
const LAST_UPDATED = "2026-12-24";

/** Frozen copy says "publication date" where the route's date belongs;
 *  the date is filled in at render, the words stay as written. */
function withDate(text: string) {
  return renderInline(text.replace(/publication date/g, LAST_UPDATED));
}

export default function SentenceShortenerPage() {
  const lede =
    page.heroText ??
    (page.sections[0]?.body.split(/(?<=\.)\s+/)[0] ?? "");
  return (
    <>
      <SiteHeader config={siteConfigJson as unknown as SiteConfig} />
      <main id="main">
        <div className="ps-hero-field">
          <div className="ps-hero-inner">
            <h1 className="ps-hero-title">{page.h1}</h1>
            {/* The same engine as the home tool, opened on the sentence
                preset; the quiet switch beside it returns to the paragraph
                scope without touching the editor's own controls. */}
            <p className="ps-scope-row">
              <span className="ps-scope-current">Preset: sentence scope</span>
              <a className="ps-scope-switch" href="/#tool">
                Switch to paragraph scope
              </a>
            </p>
            <ShortenerTool t={t} />
          </div>
        </div>
        <div className="ps-body">
          {lede ? <p className="ps-intro">{lede}</p> : null}
          {page.sections.map((section) => (
            <section key={section.id} id={section.id} className="ps-section">
              <h2>{section.title}</h2>
              <p>{withDate(section.body)}</p>
              {section.items ? (
                <div className="ps-plan-grid">
                  {section.items.map((item) => (
                    <div key={item.title} className="ps-plan-card">
                      <h3>{item.title}</h3>
                      <p>{withDate(item.body)}</p>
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
                <p>{withDate(entry.answer)}</p>
              </details>
            ))}
          </section>
          <section id="related" className="ps-section">
            <h2>Related reading</h2>
            <p>
              Working to a strict assignment or report limit? The guide{" "}
              <a href="/how-to-reduce-word-count/">
                How to reduce word count without losing meaning
              </a>{" "}
              walks through the full process — plan the gap, cut redundancy and
              verify what stays — with this tool as the verified final step.
            </p>
            <p>
              New to shortening whole passages? The guide{" "}
              <a href="/paragraph-shortener/">Paragraph Shortener</a> explains
              what a paragraph shortener changes, when to shorten a paragraph
              and how to review each cut before you finish in the tool.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter config={siteConfigJson as unknown as SiteConfig} />
    </>
  );
}
