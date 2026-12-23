"use client";

// The header bar: brand on the left, the page links grouped close together,
// the account action at the right end, and one menu button on a phone.
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AccountArea } from "@/components/AccountArea";
import type { NavLink } from "./chrome-types";

export default function HeaderClient({
  brandName,
  brandLogo,
  links,
}: {
  brandName: string;
  brandLogo: string;
  links: NavLink[];
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) =>
    pathname === href || pathname === href.replace(/\/$/, "");

  return (
    <header className="ss-header ps-header">
      <div className="ps-header-inner">
        <a href="/" className="ps-brand">
          <img src={brandLogo} alt="" width={30} height={30} />
          <span className="ps-brand-name">{brandName}</span>
        </a>
        <nav className="ps-nav-links" aria-label="Main">
          {links.map((link) => (
            <a
              key={link.href}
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
        <div className="ps-phone-menu" id="ps-phone-menu">
          <nav aria-label="All pages">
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
          <AccountArea layout="list" />
        </div>
      ) : null}
    </header>
  );
}
