// The shared chrome: the header every page renders under, the footer every
// page ends with, and the words that hold them together.
import Link from "next/link";
import configJson from "@/lib/site-config.json";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import HeaderClient from "./HeaderClient";

type NavLink = { label: string; href: string };
type LinkGroup = { title: string; links: NavLink[] };

const config = configJson as unknown as {
  brandName: string;
  brandLogo: string;
  language: string;
  nav: NavLink[];
  fontLinks?: string[];
  footerGroups: LinkGroup[];
  footerNote: string;
};

const t = uiStringsFor(config.language ?? "en");

/** The site's fonts, loaded once, on every page. */
function FontLinks() {
  return (
    <>
      {config.fontLinks?.map((href) => (
        <link key={href} rel="stylesheet" href={href} />
      )) ?? null}
    </>
  );
}

export type SiteHeaderProps = {
  /** The site's config: the nav the header renders comes from it. */
  config: SiteConfig;
  /** Overrides the pathname usePathname reads, for a render standing in for
   *  another route (FrozenCopy and NativeToolHome pass it). */
  currentPath?: string;
};

export function SiteHeader({ config: site, currentPath }: SiteHeaderProps) {
  return (
    <>
      <FontLinks />
      <a className="ps-skip" href="#tool">{t.skipToTool}</a>
      <HeaderClient
        config={site}
        currentPath={currentPath}
        brandName={site.brandName}
        brandLogo={site.brandLogo}
        links={site.nav}
      />
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="ps-footer">
      <div className="ps-footer-inner">
        <div className="ps-footer-brand">
          <img src={config.brandLogo} alt="" width={28} height={28} />
          <p className="ps-footer-name">{config.brandName}</p>
          <p className="ps-footer-tag">{t.footerTagline}</p>
        </div>
        {config.footerGroups.map((group) => (
          <nav key={group.title} className="ps-footer-group" aria-label={group.title}>
            <p className="ps-footer-group-title">{group.title}</p>
            <ul>
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <p className="ps-footer-note">{config.footerNote}</p>
      </div>
    </footer>
  );
}
