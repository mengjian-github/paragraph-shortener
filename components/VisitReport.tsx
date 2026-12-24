"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { pageView } from "@/lib/shipsite-events";

/**
 * The selling funnel's visit step. The step id is "visit", but the kit counts
 * that step from page_view entrances (owner-accounts.md §Events: the kit
 * reports page_view, and step ids are not event names), so this never sends a
 * separate "visit" event — that would double-count against the kit's own
 * page_view on every page. What this adds is a fallback only: if the page
 * carries no SiteEvents watcher (a page outside the shared layout) and the
 * kit has not recorded a page_view for this path, it reports page_view once
 * through the kit's own pageView(), which enforces the measurement mode, the
 * DNT/GPC privacy signal and the automated-probe exclusion, and dedupes
 * repeats itself. Never any visit count of its own invention.
 */
export function VisitReport() {
  const path = usePathname();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const seen = () => {
        const w = window as any;
        const rows = w.__shipsiteEvents;
        // The kit records every event it sends here as { name, path, ... },
        // including its own page_view. No other global is exposed.
        if (Array.isArray(rows)) {
          // The kit records with location.pathname (trailing slash kept);
          // usePathname drops it. Compare on the slash-less form.
          const bare = path === "/" ? "/" : path.replace(/\/+$/, "");
          if (rows.some((r: any) => r?.name === "page_view" && (r?.path === bare || String(r?.path ?? "").replace(/\/+$/, "")) === bare)) return true;
        }
        return false;
      };
      // Give the kit's SiteEvents watcher its turn first, then fill the gap.
      timer = setTimeout(() => {
        if (!seen()) pageView();
      }, 1200);
    } catch {}
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [path]);
  return null;
}

export default VisitReport;
