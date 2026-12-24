"use client";
// The owner's measurement tags (platform-owned kit component, the site's copy of
// .shipsite/plan/tool-specs.json's AnalyticsTags.tsx — shipsite-check rewrites it
// when analyticsTags changes). The tags live in lib/site-config.json, key
// analyticsTags; each key loads only when the owner has that platform, and only
// on a production build (NEXT_PUBLIC_BUILD_ENV=production), never on the preview.
// It renders nothing: the effect appends each vendor's script to document.head,
// with the vendor bootstrap written as ordinary code, never as script text.
import { useEffect } from "react";
import { siteConfig } from "../lib/site-config";

/** Appends one script element, marked with the vendor attribute it needs. */
function appendScript(src: string, attrs: Record<string, string> = {}): void {
  if (document.head.querySelector(`script[src="${src}"]`)) return;
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
}

export function AnalyticsTags(): null {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = siteConfig.analyticsTags;
    if (!tags) return;
    const w = window as any;

    // GA4 — the gtag bootstrap, then the measurement script.
    if (tags.ga4) {
      w.dataLayer = w.dataLayer || [];
      w.gtag = function () { w.dataLayer.push(arguments); };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      appendScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`);
    }

    // Microsoft Clarity — the queue stub, then the tag script.
    if (tags.clarity) {
      w.clarity = w.clarity || function () { (w.clarity.q = w.clarity.q || []).push(arguments); };
      appendScript(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`);
    }

    // Google Tag Manager — the dataLayer start, then the container loader.
    if (tags.gtm) {
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`);
    }

    // Cloudflare Web Analytics — the beacon token rides on the script element.
    if (tags.cloudflare) {
      appendScript("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }

    // Plausible — the src comes from the config (never written here) and must be
    // a real https URL before it is put on the page.
    if (tags.plausible?.src) {
      try {
        if (new URL(tags.plausible.src).protocol !== "https:") return;
      } catch {
        return;
      }
      appendScript(tags.plausible.src, tags.plausible.domain ? { "data-domain": tags.plausible.domain } : {});
    }
  }, []);

  return null;
}
