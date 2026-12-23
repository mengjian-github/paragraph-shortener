"use client";

// The Paragraph Shortener tool: one bounded workbench. The visitor pastes
// text, sets a target, presses Shorten; the proof lands beside the button
// with the teal strike on every cut. Nothing leaves the browser — the whole
// engine runs on this page (lib/shorten.ts).
import { useMemo, useRef, useState } from "react";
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
import { entryOffer } from "@/lib/entry-offer";
import { LimitCard, OfferCard } from "@/components/Paywall";

const SAMPLE =
  "In order to understand the competitive landscape, our team conducted a comprehensive analysis of the market, and it is important to note that, due to the fact that consumer preferences have shifted, we believe that it is absolutely essential that we adapt our strategy in a timely manner in order to remain competitive in the marketplace going forward.";

type View = "marked" | "clean";

export default function ShortenerTool({ t }: { t: UiStrings }) {
  const [source, setSource] = useState("");
  const [mode, setMode] = useState<TargetMode>("percent");
  const [amount, setAmount] = useState("10");
  const [result, setResult] = useState<ShortenResult | null>(null);
  const [restored, setRestored] = useState<Set<number>>(new Set());
  const [undoStack, setUndoStack] = useState<number[][]>([]);
  const [view, setView] = useState<View>("marked");
  const [exportStatus, setExportStatus] = useState("");
  const [error, setError] = useState("");
  const sourceRef = useRef<HTMLTextAreaElement>(null);

  const ready = source.trim().length > 0;

  const live = useMemo(() => {
    if (!ready) return null;
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return null;
    return shorten(source, mode, value);
  }, [source, mode, amount, ready]);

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
    if (!Number.isFinite(value) || value <= 0 || value > 100000) {
      setError(t.errorAmount);
      return;
    }
    setError("");
    setRestored(new Set());
    setUndoStack([]);
    setView("marked");
    setExportStatus("");
    setResult(shorten(source, mode, value));
  }

  function restoreCut(index: number) {
    if (!result || restored.has(index)) return;
    setUndoStack((stack) => [...stack, [...restored]]);
    setRestored((set) => new Set(set).add(index));
    setExportStatus(t.restored);
  }

  function undoRestore() {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setRestored(new Set(last));
    setExportStatus("");
  }

  function trySample() {
    setSource(SAMPLE);
    setError("");
  }

  async function copyResult() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(cleanNow);
      setExportStatus(t.copied);
    } catch {
      setExportStatus(t.copiedFail);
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
    URL.revokeObjectURL(url);
    setExportStatus(t.downloaded);
  }

  function clearAll() {
    setSource("");
    setResult(null);
    setRestored(new Set());
    setUndoStack([]);
    setExportStatus("");
    setError("");
  }

  const state = result ? "result" : "idle";
  const savedWords = result ? result.originalWords - countWords(cleanNow) : 0;
  const savedChars = result ? result.originalChars - cleanNow.length : 0;
  const savedPercent =
    result && result.originalWords > 0
      ? Math.round((savedWords / result.originalWords) * 100)
      : 0;
  const gapLine = result
    ? result.gapWords !== null
      ? formatMessage(t.overTargetWords, { n: result.gapWords })
      : result.gapChars !== null
        ? formatMessage(t.overTargetChars, { n: result.gapChars })
        : t.targetReached
    : "";
  const summary = result
    ? savedChars >= savedWords * 6
      ? formatMessage(t.savedChars, { chars: savedChars, percent: savedPercent })
      : formatMessage(t.savedWords, { words: savedWords, percent: savedPercent })
    : "";

  return (
    <div
      className="ps-tool"
      data-capability="shortener"
      data-operation="shorten"
      data-state={state}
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
          onChange={(event) => setSource(event.target.value)}
          aria-describedby={source.includes("\f") ? "ps-second-doc-limit" : undefined}
        />
        {source.includes("\f") ? (
          <LimitCard
            id="ps-second-doc-limit"
            offer={entryOffer}
            title={t.secondDocTitle}
            limit={{ free: 1, paid: 10, unit: t.secondDocLimitUnit }}
            freeLabel={t.secondDocLimitFree}
            paidLabel={t.secondDocLimitPaid}
            workaround={t.secondDocWorkaround}
          />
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
              onChange={(event) => setMode(event.target.value as TargetMode)}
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
              max={100000}
              data-tool-input="target-value"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
        </div>
        <div className="capability-actions ps-actions">
          <button
            type="button"
            className="primary ps-btn ps-btn-primary"
            data-jtbd-action="shorten paragraph"
            aria-disabled={ready ? undefined : "true"}
            aria-busy={state === "working" ? "true" : undefined}
            onClick={run}
          >
            {ready ? t.shortens : t.notReady}
          </button>
          <button type="button" className="ps-btn ps-btn-secondary" onClick={trySample}>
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
            <div className="ps-view-toggle" role="group" aria-label={t.showEdits}>
              <button
                type="button"
                className={view === "marked" ? "is-active" : ""}
                onClick={() => setView("marked")}
              >
                {t.showEdits}
              </button>
              <button
                type="button"
                className={view === "clean" ? "is-active" : ""}
                onClick={() => setView("clean")}
              >
                {t.cleanText}
              </button>
            </div>
          </div>

          {view === "marked" ? (
            <p className="ps-proof" data-tool-output="marked">
              {marked.map((seg, i) =>
                seg.cut ? (
                  <span key={i} className="ps-strike" data-suggestion="cut">
                    {seg.text}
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

          <p className="ps-target-gap" data-target-gap={result.targetReached ? "met" : "over"}>
            {gapLine}
          </p>
          {!result.targetReached ? (
            <p className="ps-gap-hint">{t.overTargetHint}</p>
          ) : null}

          {result.cuts.length > 0 ? (
            <div className="ps-suggestions">
              <h3 className="ps-suggestions-title">{t.suggestionsTitle}</h3>
              <ul>
                {result.cuts.map((cut, i) => (
                  <li
                    key={i}
                    className="ps-suggestion"
                    data-suggestion={restored.has(i) ? "restored" : "cut"}
                  >
                    <span className="ps-suggestion-pair">
                      <span className="ps-strike">{cut.original}</span>
                      {cut.replacement ? (
                        <>
                          {" → "}
                          <span className="ps-replacement">{cut.replacement}</span>
                        </>
                      ) : null}
                    </span>
                    <button
                      type="button"
                      className="ps-btn-quiet ps-restore-btn"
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
            <button type="button" className="ps-btn ps-btn-secondary" onClick={copyResult}>
              {t.copyResult}
            </button>
            <button type="button" className="ps-btn ps-btn-secondary" onClick={downloadTxt}>
              {t.downloadTxt}
            </button>
            <button type="button" className="ps-btn-quiet" onClick={clearAll}>
              {t.reset}
            </button>
            <p className="ps-export-status" data-export-status={exportStatus ? "done" : ""} role="status">
              {exportStatus}
            </p>
          </div>
          <OfferCard
            moment="result"
            offer={entryOffer}
            title={t.paywallResultTitle}
            bullets={[t.paywallResultBullet1, t.paywallResultBullet2, t.paywallResultBullet3]}
            workaround={t.paywallWorkaround}
          />
          <p className="ps-finish-note">{t.finishNote}</p>
        </div>
      ) : null}
    </div>
  );
}
