// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.

/** Every string the site's code uses, in the primary language. */
const primary = {
  brandMark: "Paragraph Shortener",
  menuOpen: "Open menu",
  menuClose: "Close menu",
  skipToTool: "Skip to the shortener",
  skipToContent: "Skip to content",

  toolLabel: "Paragraph Shortener",
  textLabel: "Your text — plain text from any editor. Nothing leaves your browser.",
  textPlaceholder: "Paste the paragraph you need shorter…",
  targetLabel: "Target type",
  targetPercent: "Percent to cut",
  targetWords: "Exact word count",
  targetChars: "Exact character count",
  amountLabel: "Target amount",
  amountHintPercent: "How much of the word count to cut (10–90)",
  amountHintWords: "The word count to land on",
  amountHintChars: "The character count to land on",
  shortens: "Shorten paragraph",
  notReady: "Add your text",
  working: "Cutting the padding…",
  trySample: "Try a sample",
  reset: "Clear",
  cleanText: "Clean text",
  showEdits: "Show edits",
  copyResult: "Copy result",
  downloadTxt: "Download TXT",
  copied: "Copied to clipboard",
  copiedFail: "Copy failed — select the text manually.",
  downloaded: "TXT downloaded",
  restore: "Restore",
  restored: "Restored",
  undo: "Undo",
  suggestionsTitle: "Every cut, one by one",
  suggestionsEmpty: "No safe cuts found for this target. Nothing was changed.",
  countsOriginal: "Original",
  countsResult: "Result",
  countsWords: "words",
  countsChars: "chars",
  savedWords: "Saved {words} words ({percent}%)",
  savedChars: "Saved {chars} characters ({percent}%)",
  targetReached: "Target reached",
  overTargetWords: "Over target by {n} words",
  overTargetChars: "Over target by {n} characters",
  overTargetHint: "This text holds names, numbers, quotes or citations the engine protects. Restore a suggestion, or set a different target.",
  errorEmpty: "Add your text first, then shorten.",
  errorAmount: "Enter a target amount between 1 and 100000.",
  errRetry: "Try again — nothing was changed.",

  paywallResultTitle: "One draft is free. Every cut, on Pro",
  paywallResultBullet1: "Batch local compression of up to 10 documents per run",
  paywallResultBullet2: "Custom phrase lists of up to 200 replacement rules",
  paywallResultBullet3: "Priority queue ahead of free users",
  paywallWorkaround: "Shorten one document at a time on Free, as long as you like.",

  secondDocTitle: "Free shortens one document at a time",
  secondDocWorkaround: "Shorten the first document, then clear it and shorten the next.",
  secondDocLimitFree: "Free",
  secondDocLimitPaid: "Pro",
  secondDocLimitUnlimited: "10 documents per run",
  secondDocLimitUnit: "documents",
  secondDocAria: "Document two is on the list. Free shortens one document at a time; Pro takes up to ten.",
  finishNote: "Finished in under a second, on this page — the text never left your browser.",


  footerTagline: "Cut the padding, not the proof.",
  footerLegal: "Legal",
  footerSite: "Site",
  footerNote: "Runs in your browser. No text is uploaded, stored or used to train anything.",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
