"use client";

// The Paragraph Shortener tool: one bounded workbench. The visitor pastes
// text, sets a target, presses Shorten; the proof lands beside the button
// with the teal strike on every cut. Nothing leaves the browser — the whole
// engine runs on this page (lib/shorten.ts).
import { useRef, useState } from "react";
import {
  applyCuts,
  countWords,
  markedSegments,
  shorten,
  type Cut,
  type MarkedSegment,
  type ShortenResult,
  type TargetMode,
} from "@/lib/shorten";
import { formatMessage, type UiStrings } from "@/lib/ui-strings";

const SAMPLE =
  "In order to understand the competitive landscape, our team conducted a comprehensive analysis of the market, and it is important to note that, due to the fact that consumer preferences have shifted, we believe that it is absolutely essential that we adapt our strategy in a timely manner in order to remain competitive in the marketplace going forward.";

type View = "marked" | "clean";

export default function ShortenerTool({ t }: { t: UiStrings }) {
  const [source, setSource] = useState("");
  const [mode, setMode] = useState<TargetMode>("percent");
  const [amount, setAmount] = useState("25");
  const [result, setResult] = useState<ShortenResult | null>(null);
  const [restored, setRestored] = useState<Set<number>>(new Set());
  const [undoStack, setUndoStack] = useState<number[][]>([]);
  const [view, setView] = useState<View>("marked");
  const [exportStatus, setExportStatus] = useState("");
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<"idle" | "working" | "result">("idle");
  const [sampled, setSampled] = useState(false);
  const sourceRef = useRef<HTMLTextAreaElement>(null);

  const ready = source.trim().length > 0;

  const revision = useRef(0);
  const maxAmount = mode === "percent" ? 99 : 100000;

  function invalidate() {
    revision.current++;
    setResult(null);
    setRestored(new Set());
    setUndoStack([]);
    setView("marked");
    setExportStatus("");
    setError("");
    setPhase("idle");
    setSampled(false);
  }

  const activeCuts: Cut[] = result
    ? result.cuts.filter((_, i) => !restored.has(i))
    : [];
  const marked: MarkedSegment[] = result
    ? markedSegments(source, activeCuts)
    : [];
  const cleanNow = result
    ? applyCuts(source, activeCuts, new Set(activeCuts.map((_, i) => i)))
    : "";

  function run() {
    if (!ready) {
      setError(t.errorEmpty);
      sourceRef.current?.focus();
      return;
    }
    const value = Number(amount);
    if (!Number.isSafeInteger(value) || value <= 0 || value > maxAmount) {
      setError(mode === "percent" ? t.amountHintPercent : t.errorAmount);
      return;
    }
    setError("");
    setRestored(new Set());
    setUndoStack([]);
    setView("clean");
    setExportStatus("");
    revision.current++;
    const ticket = revision.current;
    setPhase("working");
    // One tick so the frame walks idle → working → result and the page's
    // event record sees task_start and task_complete, not a single jump.
    window.setTimeout(() => {
      if (revision.current !== ticket) return;
      setResult(shorten(source, mode, value));
      setPhase("result");
    }, 120);
  }

  function restoreCut(index: number) {
    if (!result || restored.has(index)) return;
    revision.current++;
    setUndoStack((stack) => [...stack, [...restored]]);
    setRestored((set) => new Set(set).add(index));
    setExportStatus(t.restored);
  }

  function undoRestore() {
    if (undoStack.length === 0) return;
    revision.current++;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setRestored(new Set(last));
    setExportStatus("");
  }

  function trySample() {
    invalidate();
    setSource(SAMPLE);
    setSampled(true);
    setError("");
  }

  async function copyResult() {
    if (!result) return;
    const ticket = revision.current;
    try {
      await navigator.clipboard.writeText(cleanNow);
      if (revision.current === ticket) setExportStatus(t.copied);
    } catch {
      if (revision.current === ticket) setExportStatus(t.copiedFail);
    }
  }

  function downloadTxt() {
    if (!result) return;
    const blob = new Blob([cleanNow], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "shortened.txt";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportStatus(t.downloaded);
  }

  function clearAll() {
    invalidate();
    setSource("");
    sourceRef.current?.focus();
  }

  const savedWords = result ? result.originalWords - countWords(cleanNow) : 0;
  const savedChars = result ? result.originalChars - cleanNow.length : 0;
  const chars = mode === "characters";
  const originalCount = result ? (chars ? result.originalChars : result.originalWords) : 0;
  const saved = chars ? savedChars : savedWords;
  const savedPercent = originalCount > 0 ? Math.round((saved / originalCount) * 100) : 0;
  const gap = result ? Math.max(0, chars
    ? cleanNow.length - (result.targetChars ?? 0)
    : countWords(cleanNow) - (result.targetWords ?? 0)) : 0;
  const met = gap === 0;
  const gapLine = met ? t.targetReached : formatMessage(chars ? t.overTargetChars : t.overTargetWords, { n: gap });
  const summary = chars
    ? formatMessage(t.savedChars, { chars: savedChars, percent: savedPercent })
    : formatMessage(t.savedWords, { words: savedWords, percent: savedPercent });

  return (
    <div
      className="ps-tool"
      style={{padding: "clamp(1rem, 3vw, 1.75rem)", marginTop: "clamp(1rem, 2.5vw, 2rem)"}}
      data-capability="paragraph-shortener"
      data-operation="shorten"
      data-state={phase}
      data-shipsite-sample={sampled ? "true" : undefined}
      id="tool"
    >
      <div className="ps-tool-inputs">
        <label className="ps-field-label" htmlFor="ps-source">
          <span>{t.textLabel}</span>
        </label>
        <textarea
          id="ps-source"
          ref={sourceRef}
          className="ps-well"
          data-tool-input="source"
          rows={7}
          value={source}
          placeholder={t.textPlaceholder}
          onChange={(event) => { invalidate(); setSource(event.target.value); }}
          aria-describedby={source.includes("\f") ? "ps-second-doc-limit" : undefined}
        />
        {source.includes("\f") ? (
          <p className="ps-error" id="ps-second-doc-limit" role="alert">
            {t.secondDocWorkaround}
          </p>
        ) : null}
        <div className="ps-target-row">
          <div className="ps-target-field">
            <label className="ps-field-label" htmlFor="ps-mode">
              {t.targetLabel}
            </label>
            <select
              id="ps-mode"
              className="ps-select"
              data-tool-input="target-mode"
              value={mode}
              onChange={(event) => { invalidate(); setMode(event.target.value as TargetMode); }}
            >
              <option value="percent">{t.targetPercent}</option>
              <option value="words">{t.targetWords}</option>
              <option value="characters">{t.targetChars}</option>
            </select>
          </div>
          <div className="ps-target-field">
            <label className="ps-field-label" htmlFor="ps-amount">
              {t.amountLabel}
            </label>
            <input
              id="ps-amount"
              className="ps-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={maxAmount}
              step={1}
              aria-invalid={error && ready ? true : undefined}
              data-tool-input="target-value"
              value={amount}
              onChange={(event) => { invalidate(); setAmount(event.target.value); }}
            />
          </div>
        </div>
        <div className="capability-actions ps-actions">
          <button
            type="button"
            className="primary ps-btn ps-btn-primary"
            data-jtbd-action="shorten paragraph"
            aria-disabled={ready ? undefined : "true"}
            onClick={run}
          >
            {ready ? t.shortens : t.notReady}
          </button>
          <button type="button" className="ps-btn ps-btn-secondary" onClick={trySample} data-shipsite-sample="true">
            {t.trySample}
          </button>
        </div>
        {error ? (
          <p className="ps-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      {result ? (
        <div className="ps-tool-result" aria-live="polite">
          <div className="ps-result-head">
            <div className="ps-result-counts">
              <span>
                {t.countsOriginal} {result.originalWords} {t.countsWords}
              </span>
              <span className="ps-count-result">
                {t.countsResult} {countWords(cleanNow)} {t.countsWords}
              </span>
              <strong>{summary}</strong>
            </div>
            <div style={{maxWidth:"100%", display:"grid", gridTemplateColumns:"1fr 1fr"}} className="ps-view-toggle" role="group" aria-label={t.showEdits}>
              <button
                type="button"
                className={view === "marked" ? "is-active" : ""}
                onClick={() => setView("marked")}
                style={{paddingInline:"clamp(.4rem, 2vw, 1.1rem)"}}
                aria-pressed={view === "marked"}
              >
                {t.showEdits}
              </button>
              <button
                type="button"
                className={view === "clean" ? "is-active" : ""}
                onClick={() => setView("clean")}
                style={{paddingInline:"clamp(.4rem, 2vw, 1.1rem)"}}
                aria-pressed={view === "clean"}
              >
                {t.cleanText}
              </button>
            </div>
          </div>

          {view === "marked" ? (
            <p className="ps-proof" data-tool-output="marked">
              {marked.map((seg, i) =>
                seg.cut ? (
                  <span key={i} data-suggestion="cut">
                    <del className="ps-strike">{seg.text}</del>
                    {seg.replacement && <ins className="ps-replacement"> {seg.replacement}</ins>}
                  </span>
                ) : (
                  <span key={i}>{seg.text}</span>
                ),
              )}
            </p>
          ) : (
            <p className="ps-proof ps-proof-clean" data-tool-output="clean">
              {cleanNow}
            </p>
          )}

          <p className="ps-target-gap" data-target-gap={met ? "met" : "over"}>
            {gapLine}
          </p>
          {!met ? (
            <p className="ps-gap-hint">{t.overTargetHint}</p>
          ) : null}

          {result.cuts.length > 0 ? (
            <div className="ps-suggestions">
              <h3 className="ps-suggestions-title">{t.suggestionsTitle}</h3>
              <ul style={{display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(min(100%, 27rem), 1fr))"}}>
                {result.cuts.map((cut, i) => (
                  <li
                    key={i}
                    className="ps-suggestion"
                    style={{flexWrap:"wrap", alignItems:"center", gap:".3rem .75rem"}}
                    data-suggestion={restored.has(i) ? "restored" : "cut"}
                  >
                    <span className="ps-suggestion-pair" style={{flex:"1 1 12rem"}}>
                      {view === "clean" ? (
                        <>
                          <span>{i + 1}. </span>
                          {restored.has(i) ? cut.original.trim() : cut.replacement
                            ? <span className="ps-replacement">{cut.replacement}</span>
                            : <span>−{cut.original.length} {t.countsChars}</span>}
                        </>
                      ) : (
                        <>
                          <span className="ps-strike">{cut.original}</span>
                          {cut.replacement ? (
                            <>
                              {" → "}
                              <span className="ps-replacement">{cut.replacement}</span>
                            </>
                          ) : null}
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      className="ps-btn-quiet ps-restore-btn"
                      style={{minHeight:44, paddingInline:".35rem"}}
                      aria-label={(restored.has(i) ? t.restored : t.restore) + " " + cut.original}
                      data-restore-suggestion={i}
                      disabled={restored.has(i)}
                      onClick={() => restoreCut(i)}
                    >
                      {restored.has(i) ? t.restored : t.restore}
                    </button>
                  </li>
                ))}
              </ul>
              {undoStack.length > 0 ? (
                <button type="button" className="ps-btn-quiet" onClick={undoRestore}>
                  {t.undo}
                </button>
              ) : null}
            </div>
          ) : (
            <p className="ps-gap-hint">{t.suggestionsEmpty}</p>
          )}

          <div className="ps-export-row">
            <button type="button" className="ps-btn ps-btn-secondary" onClick={copyResult} data-shipsite-export="copy">
              {t.copyResult}
            </button>
            <button type="button" className="ps-btn ps-btn-secondary" onClick={downloadTxt} data-shipsite-export="txt">
              {t.downloadTxt}
            </button>
            <button type="button" className="ps-btn-quiet" onClick={clearAll}>
              {t.reset}
            </button>
            <p className="ps-export-status" data-export-status={exportStatus ? "done" : ""} role="status">
              {exportStatus}
            </p>
          </div>
          <p className="ps-finish-note">{t.finishNote}</p>
        </div>
      ) : null}
    </div>
  );
}
