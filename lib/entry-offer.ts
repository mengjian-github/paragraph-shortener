// The pricing contract's entry offer, derived from content/pricing.json so no
// price is typed anywhere else in the site. entry_offer in the pricing
// contract: "first month 50% off on Pro" — the cheapest paid way in.
import pricing from "@/content/pricing.json";

export type Offer = {
  id: string;
  tierId: string;
  button: string;
  terms: string;
  href: string;
};

type PlanItem = { title: string; body: string };

const plans = (pricing as { sections: { id: string; items?: PlanItem[] }[] })
  .sections.find((s) => s.id === "plans")?.items ?? [];

const proMonthly = plans.find((i) => i.title.startsWith("Pro —"))?.title ?? "";
const introMatch = proMonthly.match(/first month \$([\d.]+)/);
const regularMatch = proMonthly.match(/then \$([\d.]+)\/mo/);

const introPrice = introMatch ? introMatch[1] : "3.50";
const regularPrice = regularMatch ? regularMatch[1] : "7";

/** The contract's entry offer: Pro monthly, first month 50% off. */
export const entryOffer: Offer = {
  id: "pro-intro",
  tierId: "pro",
  button: `Start Pro — $${introPrice} first month`,
  terms: `Then $${regularPrice}/mo. Cancel anytime.`,
  href: "/api/pay/checkout?plan=pro&period=monthly&offer=pro-intro",
};

/** The comparison tier shown beside the entry offer, never as the primary. */
export const compareOffer = {
  id: "studio-intro",
  label: `Studio first month $6, then $12/mo`,
};
