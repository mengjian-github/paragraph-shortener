import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Prose } from "@/components/site/Prose";
import ContactForm from "./ContactForm";
import siteConfigJson from "@/lib/site-config.json";
import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";

type Props = { content: PageContent };

const contactRoute = (siteConfigJson as unknown as {routes?: Array<{path: string; lastModified?: string}>}).routes?.find((r) => r.path === "/contact/");
const lastUpdated = contactRoute?.lastModified;

function formatDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", {day: "numeric", month: "long", year: "numeric", timeZone: "UTC"});
}

export default function ContactPage({ content }: Props) {
  return (
    <>
      <SiteHeader config={siteConfigJson as unknown as SiteConfig} />
      <main id="main" className="ps-contact">
        <header className="ps-page-head">
          <h1>{content.h1}</h1>
          {content.description ? <p className="ps-page-lede">{content.description}</p> : null}
        </header>

        <ContactForm />

        {content.sections.map((section) => (
          <section key={section.id} id={section.id} className="ps-contact-section">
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

        {lastUpdated ? (
          <p className="ps-updated">
            Last updated{" "}
            <time dateTime={lastUpdated}>{formatDate(lastUpdated)}</time>.
          </p>
        ) : null}
      </main>
      <SiteFooter config={siteConfigJson as unknown as SiteConfig} />
    </>
  );
}
