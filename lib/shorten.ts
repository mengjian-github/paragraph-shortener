// The shortening engine. Deterministic rule-based editing that runs in the
// visitor's browser: collapse redundant phrases, replace wordy constructions,
// trim filler — and never touch names, numbers, dates, quotes, citations,
// URLs, negations or conditionals. Same input, same output, every time.

export type TargetMode = "percent" | "words" | "characters";

export type Cut = {
  original: string;
  replacement: string;
  start: number;
  end: number;
};

export type MarkedSegment = {
  text: string;
  cut: boolean;
  replacement: string;
};

export type ShortenResult = {
  clean: string;
  marked: MarkedSegment[];
  cuts: Cut[];
  originalWords: number;
  resultWords: number;
  originalChars: number;
  resultChars: number;
  targetWords: number | null;
  targetChars: number | null;
  gapWords: number | null;
  gapChars: number | null;
  targetReached: boolean;
};

// Longest phrases first so a long phrase consumes its own words before a
// shorter rule could nibble at them. Every replacement keeps grammar intact.
const RULES: ReadonlyArray<{ from: string; to: string }> = [
  { from: "in spite of the fact that", to: "although" },
  { from: "due to the fact that", to: "because" },
  { from: "owing to the fact that", to: "because" },
  { from: "in the event that", to: "if" },
  { from: "at this point in time", to: "now" },
  { from: "at the present time", to: "now" },
  { from: "for the purpose of", to: "for" },
  { from: "in the near future", to: "soon" },
  { from: "a large number of", to: "many" },
  { from: "a small number of", to: "a few" },
  { from: "the vast majority of", to: "most" },
  { from: "a majority of", to: "most" },
  { from: "during the course of", to: "during" },
  { from: "in the process of being", to: "being" },
  { from: "in order to", to: "to" },
  { from: "in order for", to: "for" },
  { from: "has the ability to", to: "can" },
  { from: "have the ability to", to: "can" },
  { from: "is able to", to: "can" },
  { from: "are able to", to: "can" },
  { from: "utilization of", to: "use of" },
  { from: "commence", to: "start" },
  { from: "terminate", to: "end" },
  { from: "utilize", to: "use" },
  { from: "utilizes", to: "uses" },
  { from: "utilizing", to: "using" },
  { from: "very few", to: "few" },
  { from: "each and every", to: "every" },
  { from: "completely eliminate", to: "eliminate" },
];

type Token = {
  str: string;
  start: number;
  end: number;
  protected: boolean;
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isUrlToken(str: string): boolean {
  return /^(https?:\/\/|www\.)\S+$/i.test(str) || /[\w-]+\.(com|org|net|io|gov|edu|co|uk|ca|dev|app|ai|us|info)(\/|\b)/i.test(str);
}

// Mark the words a cut must never touch. Protection is computed once, on the
// original text, before any cut moves a word's position.
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const re = /\S+/g;
  let quote: string | null = null;
  let bracket = 0;
  let parenStart = -1;

  // Sentence starts: beginning of text and after ., !, ? followed by a space.
  const sentenceStarts = new Set<number>([0]);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ((ch === "." || ch === "!" || ch === "?") && /\s/.test(text[i + 1] ?? "")) {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      sentenceStarts.add(j);
    }
  }

  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const str = m[0];
    const start = m.index;
    const end = start + str.length;
    const bare = str.replace(/^[“"‘'(\[({]+|[”"’')\]})]+$/g, "");
    // Track quote / bracket / paren state from the leading characters.
    for (const ch of str) {
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "“" || ch === "”") quote = '"';
      else if (ch === "'" || ch === "‘" || ch === "’") quote = "'";
      if (ch === "[") bracket++;
      if (ch === "]") bracket = Math.max(0, bracket - 1);
      if (ch === "(") parenStart = start;
      if (ch === ")") parenStart = -1;
    }
    let prot = false;
    if (/\d/.test(str) || /\d/.test(bare)) prot = true;
    if (isUrlToken(str)) prot = true;
    if (bracket > 0 || quote !== null) prot = true;
    // A parenthetical holding a year or a capitalised name reads as a
    // citation: "(Smith, 2024)".
    if (parenStart >= 0 && parenStart !== start) {
      const group = text.slice(parenStart, end);
      if (/\d|(^|\s|()\p{Lu})/u.test(group)) prot = true;
    }
    const firstChar = bare[0];
    if (
      !prot &&
      firstChar !== undefined &&
      /\p{Lu}/u.test(firstChar) &&
      !sentenceStarts.has(start)
    ) {
      prot = true;
    }
    // Negations and conditionals are load-bearing.
    if (/^(not|never|no|if|unless|whether)$/i.test(bare)) prot = true;
    tokens.push({ str, start, end, protected: prot });
  }
  return tokens;
}

function findCuts(text: string): Cut[] {
  const tokens = tokenize(text);
  const cuts: Cut[] = [];
  const taken: Array<[number, number]> = [];

  const overlaps = (s: number, e: number) =>
    taken.some(([ts, te]) => s < te && e > ts);

  for (const rule of RULES) {
    const re = new RegExp(`\\b${escapeRegExp(rule.from)}\\b`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const s = m.index;
      const e = s + rule.from.length;
      if (overlaps(s, e)) continue;
      const words = tokens.filter((t) => t.start >= s && t.end <= e);
      if (words.length === 0) continue;
      // A phrase is only cut when every one of its words is unprotected.
      if (words.some((t) => t.protected)) continue;
      taken.push([s, e]);
      cuts.push({ original: rule.from, replacement: rule.to, start: s, end: e });
    }
  }
  cuts.sort((a, b) => a.start - b.start);
  return cuts;
}

export function applyCuts(
  text: string,
  cuts: Cut[],
  active: Set<number>,
): string {
  let out = text;
  // Apply from the end so earlier positions stay valid.
  const idx = Array.from(active)
    .sort((a, b) => cuts[b].start - cuts[a].start);
  for (const i of idx) {
    const c = cuts[i];
    out = out.slice(0, c.start) + c.replacement + out.slice(c.end);
  }
  return out;
}

export function markedSegments(
  text: string,
  cuts: Cut[],
): MarkedSegment[] {
  const segs: MarkedSegment[] = [];
  let pos = 0;
  for (const c of cuts) {
    if (c.start > pos) segs.push({ text: text.slice(pos, c.start), cut: false, replacement: "" });
    segs.push({ text: c.original, cut: true, replacement: c.replacement });
    pos = c.end;
  }
  if (pos < text.length) segs.push({ text: text.slice(pos), cut: false, replacement: "" });
  return segs;
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export function shorten(
  text: string,
  mode: TargetMode,
  rawValue: number,
): ShortenResult {
  const originalWords = countWords(text);
  const originalChars = text.length;
  let targetWords: number | null = null;
  let targetChars: number | null = null;

  if (mode === "percent") {
    targetWords = originalWords * (1 - rawValue / 100);
  } else if (mode === "words") {
    targetWords = rawValue;
  } else {
    targetChars = rawValue;
  }

  const overTarget =
    targetWords !== null ? originalWords > targetWords : originalChars > (targetChars as number);

  let cuts: Cut[] = [];
  if (overTarget) cuts = findCuts(text);

  const clean = applyCuts(text, cuts, new Set(cuts.map((_, i) => i)));
  const resultWords = countWords(clean);
  const resultChars = clean.length;

  const gapWords =
    targetWords !== null && resultWords > targetWords
      ? Math.ceil(resultWords - targetWords)
      : null;
  const gapChars =
    targetChars !== null && resultChars > targetChars
      ? Math.ceil(resultChars - targetChars)
      : null;

  const marked = markedSegments(text, cuts);

  return {
    clean,
    marked,
    cuts,
    originalWords,
    resultWords,
    originalChars,
    resultChars,
    targetWords,
    targetChars,
    gapWords,
    gapChars,
    targetReached: gapWords === null && gapChars === null,
  };
}

export const SAMPLE_TEXT =
  "The lab stayed open due to the fact that 12 samples were tested on 3 June 2027 and not discarded. In order to keep the chain of custody intact, the technician utilized a sealed log, and very few entries were made by hand.";
