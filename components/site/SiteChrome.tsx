"use client";

// The shared chrome: the header every page renders under, the footer every
// page ends with, and the words that hold them together.
// Client because SiteHeader reads usePathname to mark the current nav link.
import Link from "next/link";
import { AccountArea } from "@/components/AccountArea";
import { usePathname } from "next/navigation";
import { useState } from "react";
import configJson from "@/lib/site-config.json";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";

type NavLink = { label: string; href: string };
type LinkGroup = { title: string; links: NavLink[] };

const siteConfig = configJson as unknown as {
  brandName: string;
  brandLogo: string;
  language: string;
  nav: NavLink[];
  fontLinks?: string[];
  footerGroups: LinkGroup[];
  footerNote: string;
};

const t = uiStringsFor(siteConfig.language ?? "en");

/** The site's fonts, loaded once, on every page. */
function FontLinks() {
  return (
    <>
      {siteConfig.fontLinks?.map((href) => (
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

/** The header bar: brand on the left, the page links grouped close together,
 *  and one menu button on a phone. Local so the chrome contract reads it. */
function HeaderClient({
  brandName,
  brandLogo,
  links,
  currentPath,
}: {
  brandName: string;
  brandLogo: string;
  links: NavLink[];
  currentPath?: string;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // currentPath stands in for the route this render represents (FrozenCopy and
  // NativeToolHome pass it); the live route otherwise comes from usePathname.
  const path = currentPath ?? pathname;
  const isActive = (href: string) =>
    path === href || path === href.replace(/\/$/, "");

  return (
    <header className="ss-header ps-header">
      <div className="ps-header-inner">
        <a href="/" className="ps-brand">
          <img src={brandLogo} alt="" width={30} height={30} className="brand-logo" />
          <span className="ps-brand-name">{brandName}</span>
        </a>
        <nav className="ps-nav-links" aria-label="Main">
          {links.map((link) => (
            <a
              key={link.href}
              className="nav-link"
              href={link.href}
              aria-current={isActive(link.href) ? "page" : undefined}
            >
              {link.label}
            </a>
          ))}
        </nav>
        <div className="ps-header-end">
          <AccountArea />
          <button
            type="button"
            className="ps-menu-btn"
            aria-expanded={open}
            aria-controls="ps-phone-menu"
            onClick={() => setOpen(!open)}
          >
            {open ? "Close menu" : "Menu"}
          </button>
        </div>
      </div>
      {open ? (
        <div className="mobile-nav ps-phone-menu" id="ps-phone-menu">
          <nav aria-label="All pages">
            <AccountArea layout="list" />
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                aria-current={isActive(link.href) ? "page" : undefined}
              >
                {link.label}
              </a>
            ))}
            <a href="/contact/" onClick={() => setOpen(false)}>Contact</a>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

export function SiteHeader({ config, currentPath }: SiteHeaderProps) {
  return (
    <>
      <FontLinks />
      <a className="ps-skip" href="#tool">{t.skipToTool}</a>
      <HeaderClient
        brandName={config.brandName}
        brandLogo={config.brandLogo ?? ""}
        links={config.nav}
        currentPath={currentPath}
      />
    </>
  );
}

export function SiteFooter({ config }: { config: SiteConfig }) {
  return (
    <footer className="ps-footer">
      <div className="ps-footer-inner">
        <div className="ps-footer-brand">
          {config.brandLogo ? (
            <img src={config.brandLogo} alt="" width={28} height={28} />
          ) : null}
          <p className="ps-footer-name">{config.brandName}</p>
          <p className="ps-footer-tag">{t.footerTagline}</p>
        </div>
        {(config.footerGroups ?? []).map((group) => (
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
