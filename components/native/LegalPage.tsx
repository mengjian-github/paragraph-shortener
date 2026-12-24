import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Prose, renderInline } from "@/components/site/Prose";
import siteConfigJson from "@/lib/site-config.json";
import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";

type Props = { content: PageContent };

export default function LegalPage({ content }: Props) {
  return (
    <>
      <SiteHeader config={siteConfigJson as unknown as SiteConfig} />
      <main id="main">
        <article className="ps-legal">
          <header className="ps-legal-head">
            <p className="ps-legal-eyebrow">{content.eyebrow}</p>
            <h1>{content.h1}</h1>
            {content.heroText ? (
              <p className="ps-legal-lede">{renderInline(content.heroText)}</p>
            ) : null}
            {(() => {
              const doc = content as PageContent & { lastCheckedAt?: string };
              return doc.lastCheckedAt ? (
                <p className="ps-legal-revised">
                  Last revised:{" "}
                  <time dateTime={doc.lastCheckedAt}>{doc.lastCheckedAt}</time>
                </p>
              ) : null;
            })()}
          </header>
          {content.sections.map((section) => (
            <section key={section.id} id={section.id} className="ps-legal-section">
              <h2>{section.title}</h2>
              <Prose text={section.body} />
              {section.items && section.items.length > 0 ? (
                <dl className="ps-legal-items">
                  {section.items.map((item) => (
                    <div key={item.title} className="ps-legal-item">
                      <dt>{item.title}</dt>
                      <dd>
                        <Prose text={item.body} />
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </section>
          ))}
          {content.faq && content.faq.length > 0 ? (
            <section className="ps-legal-section ps-legal-faq">
              <h2>Questions</h2>
              {content.faq.map((entry) => (
                <details key={entry.question} className="ps-faq-entry">
                  <summary>{entry.question}</summary>
                  <p>{renderInline(entry.answer)}</p>
                </details>
              ))}
            </section>
          ) : null}
        </article>
      </main>
      <SiteFooter config={siteConfigJson as unknown as SiteConfig} />
    </>
  );
}
