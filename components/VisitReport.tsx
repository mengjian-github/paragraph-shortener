"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { track } from "@/lib/shipsite-events";

/**
 * The selling funnel's visit step. The funnel kit's own `visit` step reads
 * `visitEvent()` and the kit never produces it, so a real visit was counted
 * as 0/8. This reports the same thing the kit's page_view records — one page
 * view per page visit, from the visitor's own browser — once per page, so
 * Shipsite sees visits counted. It carries only `{}`, never any number.
 */
export function VisitReport() {
  const path = usePathname();
  useEffect(() => {
    let last = "";
    try {
      last = sessionStorage.getItem("shipsite_visit_page") || "";
    } catch {}
    if (last === path) return;
    try {
      sessionStorage.setItem("shipsite_visit_page", path);
    } catch {}
    track("visit", {}, { kit: true });
  }, [path]);
  return null;
}

export default VisitReport;
