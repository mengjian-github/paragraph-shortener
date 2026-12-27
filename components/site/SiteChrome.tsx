"use client";

// The shared chrome: the header every page renders under, the footer every
// page ends with, and the words that hold them together.
// Client because SiteHeader reads usePathname to mark the current nav link.
import Link from "next/link";
import { AccountArea, useAccount } from "@/components/AccountArea";
import { usePathname } from "next/navigation";
import { useState, useEffect, useRef } from "react";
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
  const signedIn = useAccount().status === "signed-in";
  const head = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = head.current;
    const trigger = bar?.querySelector<HTMLButtonElement>(".ps-menu-btn");
    if (!bar || !trigger) return;
    const narrow = window.matchMedia("(max-width: 1040px)");
    const reset = () => {
      setOpen(false);
    };
    const outside = (event: Event) => {
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (!trigger.contains(node) && !bar.querySelector("#ps-phone-menu")?.contains(node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (trigger.getAttribute("aria-expanded") !== "true") return;
      setOpen(false);
      trigger.focus({ preventScroll: true });
    };
    narrow.addEventListener("change", reset);
    document.addEventListener("focusin", outside);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      narrow.removeEventListener("change", reset);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  // currentPath stands in for the route this render represents (FrozenCopy and
  // NativeToolHome pass it); the live route otherwise comes from usePathname.
  const path = currentPath ?? pathname;
  const isActive = (href: string) =>
    path === href || path === href.replace(/\/$/, "");

  return (
    <header ref={head} className="ss-header ps-header">
      <style>{`.ps-header .ps-access-slot{display:flex;align-items:center;flex:0 1 auto;min-width:0}
.ps-header .ps-access-slot>*{max-width:100%}
.ps-header .ps-access-slot [data-shipsite-account] a,.ps-header .ps-access-slot [data-shipsite-account] button{min-height:44px;overflow-wrap:normal;word-break:normal;text-align:center}
.ps-header .ps-header-inner .ps-menu-btn{min-height:44px;flex:0 0 auto}
@media(max-width:1040px){.ps-header .ps-nav-links{display:none}.ps-header .ps-menu-btn{display:inline-flex;align-items:center;justify-content:center}.ps-header .ps-header-end{gap:8px}}
@media(max-width:550px){.ps-header .ps-header-inner{gap:6px;padding-inline:0.75rem;min-height:68px}.ps-header .ps-brand{min-width:30px;flex-shrink:0}.ps-header .ps-brand-name{display:none}.ps-header .ps-access-slot{max-width:clamp(122px,50vw,205px)}.ps-header .ps-brand img{width:30px;height:30px}.ps-header .ps-header-inner .ps-menu-btn{padding-inline:0.58rem}.ps-header .ps-access-slot a,.ps-header .ps-access-slot button{white-space:normal!important;line-height:1.2!important;font-size:14px!important;padding-inline:8px!important;max-width:100%}.ps-header .ps-header-end{gap:6px;min-width:0}}
main.ps-pricing .ps-plan-card[hidden]{display:none!important}
main.ps-pricing .ps-plan-card .ps-tier-label{color:var(--accent-ink);font-size:.8125rem;font-weight:700;letter-spacing:.04em;display:block;line-height:1.45}
.ps-plan-status{max-width:54ch;margin:1rem auto;text-align:center;padding:1rem;background:var(--accent-softer);border-radius:12px;line-height:1.5;color:var(--ink)}
.ps-plan-status a,.ps-extra a{font-weight:650;color:var(--accent-ink);text-decoration:underline;text-underline-offset:3px}
.ps-extra{margin:0 0 2.5rem;padding:clamp(1rem,3vw,1.6rem);border:1px solid var(--accent-line);border-radius:16px;color:var(--ink);background:var(--accent-softer);display:grid;grid-template-columns:minmax(0,1fr);gap:1rem;overflow-wrap:anywhere;line-height:1.55}
.ps-extra p,.ps-extra h2,.ps-extra ul{margin:0;padding:0}
.ps-extra h2{font-size:clamp(1.25rem,2.7vw,1.6rem);line-height:1.25;font-weight:650}
.ps-extra p:empty{display:none}
.ps-extra label{font-weight:600;display:grid;gap:5px;min-width:0}
.ps-extra details{border-block-start:1px solid var(--accent-line);padding-top:.6rem}
.ps-extra summary{cursor:pointer;padding:.5rem 0;min-height:44px;font-weight:650}
.ps-extra details[open]>*+*,.ps-extra #ps-upgrade p{margin-block:.75rem}
.ps-extra .ps-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:.75rem}
.ps-extra .ps-controls,.ps-extra .ps-inline,.ps-extra li{display:flex;flex-wrap:wrap;align-items:center;gap:.625rem}
.ps-extra li{padding:.8rem 0;border-bottom:1px solid var(--accent-line);justify-content:space-between}
.ps-extra li span{flex:1 1 12rem;min-width:0}
.ps-extra .ps-scroll{max-height:16rem;overflow-y:auto}
.ps-extra button,.ps-extra select,.ps-extra input:not([type=checkbox],[type=file]){border:1px solid var(--accent-line);border-radius:10px;background:white;min-height:44px;max-width:100%;padding:.6rem .85rem;color:var(--ink);font:inherit}
.ps-extra button,.ps-extra select{cursor:pointer}
.ps-extra input:not([type=checkbox],[type=file]),.ps-extra select{width:100%;min-width:0;font-weight:400}
.ps-extra button{font-weight:600;color:var(--accent-ink)}
.ps-extra button.primary,.ps-extra button:not(:disabled):hover{color:#fff;background:var(--accent)}
.ps-extra button:disabled{opacity:.6;cursor:default}
.ps-extra :focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.ps-extra .ps-inline input{width:20px;height:20px;accent-color:var(--accent)}


.ps-header .ps-access-slot :is(a,button){min-height:44px!important}
.ps-extra .ps-file-open{display:inline-flex;position:relative;align-items:center;justify-content:center;min-height:46px;max-width:100%;padding:.6rem .85rem;border:1px solid var(--accent-line);border-radius:10px;background:white;color:var(--accent-ink);cursor:pointer}
.ps-extra .ps-file-open:hover{background:var(--accent);color:white}
.ps-extra .ps-file-open:focus-within{outline:3px solid var(--accent);outline-offset:3px}
.ps-extra .ps-file-open input[type=file]{width:1px;height:1px;min-width:0;min-height:0;position:absolute;inset:50% auto auto 0;opacity:0;clip-path:inset(50%)}
`}</style>
      <div className="ps-header-inner">
        <a href="/" className="ps-brand" aria-label={brandName}>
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
          <div className={signedIn ? "ps-access-slot ps-account-wide" : "ps-access-slot"}><AccountArea /></div>
          <button
            type="button"
            className="ps-menu-btn"
            aria-expanded={open}
            aria-controls="ps-phone-menu"
            onClick={() => setOpen(!open)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </div>
      </div>
      {open ? (
        <div className="ps-phone-menu" id="ps-phone-menu" data-open="true">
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
          {signedIn && <AccountArea layout="list" />}
        </div>
      ) : null}
    </header>
  );
}

export function SiteHeader({ config, currentPath }: SiteHeaderProps) {
  return (
    <>
      <FontLinks />
      <a className="ps-skip" href="#main">{t.skipToTool}</a>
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

type Terms = { signedIn: boolean; tier:"free"|"pro"|"studio"; period:"monthly"|"yearly"|null;
  account: string|null; subscription: boolean; returning:boolean; checkoutReady:boolean;
  limits:{batchLimit:number;phraseLimit:number;exportRetentionDays:number} };
export type PaidTerms = Terms & { tier:"pro"|"studio"; account:string };

export function paidTerms(v?: Terms|null): v is PaidTerms {
  if (!v?.signedIn || !v.subscription || !v.account || !/^[0-9a-f]{64}$/.test(v.account)) return false;
  const b=v.limits;
  return !!b && (v.tier==="studio" && b.batchLimit===30 && b.phraseLimit===1000 && b.exportRetentionDays===90 ||
    v.tier==="pro" && b.batchLimit===10 && b.phraseLimit===200 && b.exportRetentionDays===7);
}
export async function currentTerms() {
  const response=await fetch("/api/pay/plan", {cache:"no-store", credentials:"same-origin",redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw new Error("Plan status unavailable");
  const next:Terms=await response.json();
  if (!["pro","studio","free"].includes(next.tier) || typeof next.checkoutReady!=="boolean" ||
      typeof next.signedIn!=="boolean" || typeof next.returning!=="boolean" || typeof next.subscription!=="boolean" ||
      (next.tier!=="free" && !paidTerms(next))) throw new Error("Could not verify the plan");
  return next;
}

export function usePlan(showPricing:boolean) {
  const auth=useAccount();
  const [info, setInfo] = useState<{auth: typeof auth; terms:Terms|null; failed:boolean}|null>(null);
  useEffect(()=>{
    if (auth.status==="loading" || (!showPricing && auth.status!=="signed-in")) return;
    let generation=0;
    const verify=()=>{
      const at=++generation;
      currentTerms().then(terms=>{
        if (at!==generation) return;
        if(terms.signedIn!==(auth.status==="signed-in")){ setInfo({auth,terms:null,failed:true});return; }
        setInfo({auth,terms,failed:false});
      },()=>{if(at===generation)setInfo({auth,terms:null,failed:true});});
    };
    verify();
    const regain=()=>{if(!document.hidden)verify()};
    window.addEventListener("focus",regain);
    window.addEventListener("pageshow",regain);
    document.addEventListener("visibilitychange",regain);
    return ()=>{ generation++;window.removeEventListener("focus",regain);window.removeEventListener("pageshow",regain);document.removeEventListener("visibilitychange",regain); };
  },[auth,showPricing]);
  return auth===info?.auth ? info : {auth,terms:null,failed:false};
}
