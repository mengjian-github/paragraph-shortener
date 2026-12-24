import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Prose } from "@/components/site/Prose";
import ContactForm from "./ContactForm";
import siteConfigJson from "@/lib/site-config.json";
import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";

type Props = { content: PageContent };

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
      </main>
      <SiteFooter config={siteConfigJson as unknown as SiteConfig} />
    </>
  );
}
