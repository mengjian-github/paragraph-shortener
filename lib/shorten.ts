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
  { from: "it is important to note that ", to: "" },
  { from: "it is worth noting that ", to: "" },
  { from: "it should be noted that ", to: "" },
  { from: "in advance of", to: "before" },
  { from: "prior to", to: "before" },
  { from: "subsequent to", to: "after" },
  { from: "in a timely manner", to: "promptly" },
  { from: "in the absence of", to: "without" },
  { from: "in the vicinity of", to: "near" },
  { from: "on a daily basis", to: "daily" },
  { from: "made a decision to", to: "decided to" },
  { from: "decided to arrange", to: "planned" },
  { from: "sent an email to", to: "emailed" },
  { from: "sent an email", to: "emailed" },
  { from: "many people", to: "many" },
  { from: "work from home", to: "telecommute" },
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

// Work in original UTF-16 offsets. Protect complete spans, including the
// first/last token of a citation, and do not mistake don't for a quotation.
function protectedSpans(text: string): Uint8Array {
  const mask = new Uint8Array(text.length);
  let quote = "", depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const wordApostrophe = (c === "'" || c === "’") && /[\p{L}\d]/u.test(text[i - 1] || "") && /\p{L}/u.test(text[i + 1] || "");
    if (quote) {
      mask[i] = 1;
      if (quote === c && !wordApostrophe) quote = "";
      continue;
    }
    if (c === "[" || c === "(") depth++;
    if (depth) mask[i] = 1;
    if (c === "]" || c === ")") depth = Math.max(0, depth - 1);
    if (c === "“" || c === "‘" || c === '"' || (c === "'" && !wordApostrophe && !/[\p{L}\d]/u.test(text[i - 1] || ""))) {
      quote = c === "“" ? "”" : c === "‘" ? "’" : c;
      mask[i] = 1;
    }
  }
  const tokens = /\S+/g;
  let part: RegExpExecArray | null;
  while ((part = tokens.exec(text))) {
    if (/\d|(?:https?:\/\/|www\.)|@|[\w-]+\.[a-z]{2,}(?=\/|$)|\b(?:not|never|no|if|unless|whether)\b/i.test(part[0])) {
      mask.fill(1, part.index, tokens.lastIndex);
    }
  }
  return mask;
}

function findCuts(text: string): Cut[] {
  const protectedText = protectedSpans(text);
  const cuts: Cut[] = [];
  const rules = [...RULES].sort((a, b) => b.from.length - a.from.length);
  for (const {from, to} of rules) {
    const re = new RegExp("\\b" + from + "\\b", "gi");
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) {
      const start = match.index;
      let end = start + match[0].length;
      if (/[\p{L}\p{N}'’_-]/u.test(text[start - 1] || "") ||
          (!from.endsWith(" ") && /[\p{L}\p{N}'’_-]/u.test(text[end] || ""))) continue;
      let i = start;
      while (i > 0 && /\s/.test(text[i - 1])) i--;
      const begins = i === 0 || /[.?!]/.test(text[i - 1]);
      if (match[0] !== from && !(begins && match[0] === from[0].toUpperCase() + from.slice(1))) continue;
      if (from === "many people" && !/^ (?:work|live|choose|need|take|are|have|say|prefer|agree|believe)\b/i.test(text.slice(end, end + 16))) continue;
      let replacement = to;
      if (to === "") {
        // Only trim an introductory clause. Keep any new initial capital
        // inside the same undo unit and never consume protected text.
        if (!begins || !/[a-z]/.test(text[end] || "")) continue;
        const first = end;
        while (end < text.length && /[a-z]/.test(text[end])) end++;
        if (/[\p{L}\d'’_-]/u.test(text[end] || "")) continue;
        replacement = text[first].toUpperCase() + text.slice(first + 1, end);
      } else if (begins) {
        replacement = to[0].toUpperCase() + to.slice(1);
      }
      if (protectedText.subarray(start, end).some(Boolean)) continue;
      protectedText.fill(1, start, end);
      cuts.push({ start, end, original: text.slice(start, end), replacement });
    }
  }
  return cuts.sort((a, b) => a.start - b.start);
}

// Choose a set that meets the requested reduction exactly when possible.
// Otherwise report the gap without cutting an extra word. A sound 0/1
// knapsack over the useful cuts: each cut used at most once, the total
// never above the budget, ties broken toward larger phrase savings.
function selectCuts(cuts: Cut[], budget: number, characters: boolean): Cut[] {
  const cost = (cut: Cut) => characters ? cut.original.length - cut.replacement.length
    : countWords(cut.original) - countWords(cut.replacement);
  const useful = cuts.filter((cut) => cost(cut) > 0);
  const total = useful.reduce((n, cut) => n + cost(cut), 0);
  if (total <= budget) return useful;
  if (budget <= 0) return [];
  const byCost = [...useful].sort((a, b) => cost(b) - cost(a));
  type Node = { cut: Cut; prev: Node | null };
  const bestSavings = new Int32Array(budget + 1);
  const bestBonus = new Float64Array(budget + 1);
  const bestNode: (Node | null)[] = new Array(budget + 1).fill(null);
  for (const cut of byCost) {
    const c = cost(cut);
    const bonus = c * c;
    for (let b = budget; b >= c; b--) {
      const savings = bestSavings[b - c] + c;
      if (savings > bestSavings[b]) continue;
      const bonusSum = bestBonus[b - c] + bonus;
      if (savings === bestSavings[b] && bonusSum <= bestBonus[b]) continue;
      bestSavings[b] = savings;
      bestBonus[b] = bonusSum;
      bestNode[b] = { cut, prev: bestNode[b - c] };
    }
  }
  const chosen = new Set<Node["cut"]>();
  let node = bestNode[budget];
  while (node) {
    chosen.add(node.cut);
    node = node.prev;
  }
  // Return in original document order: positions ascending, non-overlapping.
  return useful.filter((cut) => chosen.has(cut));
}

export function applyCuts(text: string, cuts: Cut[], active: Set<number>): string {
  const chunks: string[] = [];
  let pos = 0;
  cuts.forEach((cut, i) => {
    if (!active.has(i) || cut.start < pos || text.slice(cut.start, cut.end) !== cut.original) return;
    chunks.push(text.slice(pos, cut.start), cut.replacement);
    pos = cut.end;
  });
  chunks.push(text.slice(pos));
  return chunks.join("");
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
    targetWords = Math.floor(originalWords * (100 - rawValue) / 100);
  } else if (mode === "words") {
    targetWords = rawValue;
  } else {
    targetChars = rawValue;
  }

  const overTarget =
    targetWords !== null ? originalWords > targetWords : originalChars > (targetChars as number);

  let cuts: Cut[] = [];
  if (overTarget) {
    const savings = targetWords === null ? originalChars - (targetChars ?? originalChars) : originalWords - targetWords;
    cuts = selectCuts(findCuts(text), savings, mode === "characters");
  }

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
