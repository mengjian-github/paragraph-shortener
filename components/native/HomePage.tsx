import contentJson from "@/content/home.json";
import siteConfigJson from "@/lib/site-config.json";
import { uiStringsFor } from "@/lib/ui-strings";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Prose } from "@/components/site/Prose";
import ShortenerTool from "./ShortenerTool";
import type { SiteConfig } from "@/lib/site-config";

const siteConfig = siteConfigJson as unknown as { language: string };
const t = uiStringsFor(siteConfig.language ?? "en");

type Section = {
  id: string;
  title: string;
  body: string;
  items?: Array<{ title: string; body: string }>;
  steps?: Array<{ title: string; body: string }>;
  faq?: Array<{ question: string; answer: string }>;
};

const home = contentJson as unknown as {
  h1: string;
  heroText: string;
  sections: Section[];
};

export default function HomePage() {
  const [lede, ...rest] = home.heroText.split(/(?<=\.)\s+/);
  return (
    <>
      <SiteHeader config={siteConfigJson as unknown as SiteConfig} />
      <main id="main">
        <div className="ps-hero-field">
          <div className="ps-hero-inner">
            <h1 className="ps-hero-title">{home.h1}</h1>
            <p className="ps-hero-lede">{lede}</p>
            <ShortenerTool t={t} />
          </div>
        </div>
        <div className="ps-body">
          <p className="ps-intro">{home.heroText}</p>
          {home.sections.map((section) => (
            <section key={section.id} id={section.id} className="ps-section">
              <h2>{section.title}</h2>
              <Prose text={section.body} />
              {section.steps ? (
                <ol className="ps-steps">
                  {section.steps.map((step) => (
                    <li key={step.title}>
                      <h3>{step.title}</h3>
                      <Prose text={step.body} />
                    </li>
                  ))}
                </ol>
              ) : null}
              {section.items ? (
                <ul className="ps-items">
                  {section.items.map((item) => (
                    <li key={item.title}>
                      <h3>{item.title}</h3>
                      <Prose text={item.body} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
          <p className="ps-related">
            Working on a single sentence? The{" "}
            <a href="/sentence-shortener/">sentence shortener</a> cuts one
            sentence to an exact word or character count with the same
            review-and-restore proof.
          </p>
        </div>
      </main>
      <SiteFooter config={siteConfigJson as unknown as SiteConfig} />
    </>
  );
}
