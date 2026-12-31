import type { DocumentFileResponse } from "../../shared/document-protocol.ts";
import VisualCompare from "./VisualCompare.tsx";
import type { HostClient } from "../host-client.ts";
import { ChoiceGroup } from "@/components/ui/choice-group.tsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RecoveryDiff, RecoveryDiffReply } from "../recovery-diff.ts";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { Button } from "@/components/ui/button.tsx";
import { i18n } from "../i18n.ts";

export type Comparison = { before: string; after: string; sourceOnly?: boolean; fallback?: string; bibliography?: DocumentFileResponse["bibliography"]; changed: boolean; missing: boolean; failure?: Error };

export default function SourceCompare({ load, recovery = false, assistant = false, initialView, visual }: { load(signal: AbortSignal): Promise<Comparison>; recovery?: boolean; assistant?: boolean; initialView?: "source"; visual?: { client: HostClient; path: string; bibliography?: DocumentFileResponse["bibliography"]; unsupported?: string } }) {
  useTranslation();
  const [view, setView] = useState<"visual" | "source">(initialView ?? (visual && !visual.unsupported ? "visual" : "source"));
  const [visualError, setVisualError] = useState("");
  const unavailable = useCallback((reason: string) => { setVisualError(reason); setView("source"); }, []);
  const [result, setResult] = useState<Comparison>();
  const [diff, setDiff] = useState<RecoveryDiff>();
  const [error, setError] = useState("");
  const [sizeLimited, setSizeLimited] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [current, setCurrent] = useState(0);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    let worker: Worker | undefined;
    let computationTimeout: ReturnType<typeof setTimeout> | undefined;
    const stopWorker = () => { worker?.terminate(); worker = undefined; clearTimeout(computationTimeout); };
    const budgetError = () => i18n.t(recovery ? "Comparison is too large. Use the plaintext recovery copy." : "Comparison is too large. Narrow the changes and try again.");
    setVisualError(""); setResult(undefined); setDiff(undefined); setError(""); setSizeLimited(false); setCurrent(0);
    const timeout = setTimeout(() => controller.abort(), 15000);
    void load(controller.signal).then(value => {
      clearTimeout(timeout);
      if (!live) return;
      setResult(value);
      if (value.fallback || value.sourceOnly) setView("source");
      if (value.failure) return;
      // A request-owned worker keeps even a single expensive library call off the UI thread.
      worker = new Worker(new URL("../recovery-diff.worker.ts", import.meta.url), { type: "module" });
      computationTimeout = setTimeout(() => { stopWorker(); if (live) setError(budgetError()); }, 2000);
      worker.onmessage = (event: MessageEvent<RecoveryDiffReply>) => {
        stopWorker();
        if (!live) return;
        if ("diff" in event.data) setDiff(event.data.diff);
        else if (assistant && event.data.error === "limit") setSizeLimited(true);
        else setError(event.data.error === "failed" ? i18n.t("Comparison calculation failed.") : budgetError());
      };
      worker.onerror = () => { stopWorker(); if (live) setError(i18n.t("Comparison calculation failed.")); };
      worker.postMessage({ before: value.before, after: value.after });
    }).catch(cause => { if (live) setError(controller.signal.aborted ? i18n.t("Comparison request timed out.") : String(cause.message ?? cause)); })
      .finally(() => clearTimeout(timeout));
    return () => { live = false; clearTimeout(timeout); controller.abort(); stopWorker(); };
  }, [load, attempt, assistant]);
  function move(direction: number) {
    if (!diff?.count) return;
    const next = current === 0 ? (direction > 0 ? 1 : diff.count) : (current - 1 + direction + diff.count) % diff.count + 1;
    setCurrent(next);
    const target = region.current?.querySelector<HTMLElement>(`[data-change-start="${next}"]`);
    target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: "nearest" });
  }
  const unavailableSource = (view === "source" || !result) && error;
  const limited = view === "source" && sizeLimited;
  const notices = <>
    {result?.changed ? <p role="status">{i18n.t(recovery ? "The file changed after this record. Comparing with the current disk file." : "The file changed outside {{product}}. Comparing with the current disk file; Save will still report a conflict.")}</p> : null}
    <MissingFileNotice result={result} diff={diff} recovery={recovery} />
    {result?.fallback ? <p role="status">{i18n.t("Plaintext comparison instead of Save preview: {{reason}}", { reason: result.fallback })}</p> : null}
  </>;
  const visualReason = visualError || visual?.unsupported || (visual && result?.failure?.message);
  const visualNotice = visualReason && <p role="status">{i18n.t("Visual unavailable: {{reason}}. Use Source comparison.", { reason: visualReason })}</p>;
  return <section className="recovery-comparison" aria-label={i18n.t(assistant ? "View changes" : recovery ? "Recovery comparison" : "Changes before saving")}>
    {!assistant && view === "source" ? <p>{i18n.t("Current disk file → content Save would write. Canonical formatting changes are included.")}</p> : null}
    {(!result || result.failure || view === "source" && !diff) && <InPlaceStatus className="h-[5lh] overflow-auto"
      tone={result?.failure || unavailableSource || limited ? "error" : "info"}>
      {result?.failure ? <>{i18n.t("Save preview unavailable: {{reason}}", { reason: result.failure.message })}{notices}{visualNotice}</>
        : unavailableSource ? <div className="flex items-center gap-2">
          <span>{i18n.t("Comparison unavailable: {{reason}}", { reason: error })}</span>
          <Button size="sm" variant="outline" onClick={() => setAttempt(attempt + 1)}>{i18n.t("Retry comparison")}</Button>
        </div>
        : limited ? i18n.t("This file exceeds the full comparison limit.")
        : i18n.t(result ? "Calculating differences…" : "Loading comparison…")}
    </InPlaceStatus>}
    {!result?.failure && notices}
    {visual && !result?.sourceOnly ? <ChoiceGroup<"visual" | "source"> aria-label={i18n.t("Comparison view")} value={view} onValueChange={setView} options={[
      { value: "visual", label: i18n.t("Visual"), disabled: !!visualError || !!visual?.unsupported || !!result?.failure || !!result?.fallback },
      { value: "source", label: i18n.t("Source") },
    ]} /> : null}
    {!result?.failure && visualNotice}
    {view === "visual" && result && !result.failure && !result.fallback && !result.sourceOnly && visual ? <VisualCompare result={result} client={visual.client} path={visual.path} recovery={recovery} assistant={assistant} bibliography={result.bibliography ?? visual.bibliography} onUnavailable={unavailable} /> : null}
    {view === "source" && diff ? <>
      {diff.wordsOmitted ? <p role="status">{i18n.t("Word highlighting omitted to keep comparison responsive.")}</p> : null}
      <div className="recovery-diff-toolbar">
        <span role="status">{i18n.t("{{count}} changes", { count: diff.count })}</span>
        <Button size="sm" variant="outline" disabled={!diff.count} onClick={() => move(-1)}>{i18n.t("Previous change")}</Button>
        <Button size="sm" variant="outline" disabled={!diff.count} onClick={() => move(1)}>{i18n.t("Next change")}</Button>
        <span aria-live="polite">{current ? i18n.t("Change {{current}} of {{count}}", { current, count: diff.count }) : ""}</span>
      </div>
      <p>{i18n.t(assistant ? "Line numbers: before / current disk. − removed, + added. Long lines wrap." : recovery ? "Line numbers: disk / recovery. − removed, + added. Long lines wrap." : "Line numbers: disk / Save preview. − removed, + added. Long lines wrap.")}</p>
      <div className="recovery-diff" ref={region} tabIndex={0} role="region" aria-label={i18n.t("Source differences")}>
        {diff.groups.map((group, g) => <div key={g} data-kind={group.kind} data-change-start={group.start ? group.change : undefined}
          data-current={group.change > 0 && group.change === current} tabIndex={group.start ? -1 : undefined}
          aria-label={group.start ? i18n.t("Change {{current}} of {{count}}", { current: group.change, count: diff.count }) : undefined}>
          {group.rows.map((row, r) => <div className="recovery-diff-line" key={r}>
            <span className="recovery-diff-number">{row.old ?? ""}</span><span className="recovery-diff-number">{row.next ?? ""}</span>
            <span>{group.kind === "added" ? "+" : group.kind === "removed" ? "−" : " "}</span>
            <code>{row.words ? row.words.map((word, w) => word.added || word.removed ? <mark key={w}>{word.value.replace(/\r?\n$/, "")}</mark> : word.value.replace(/\r?\n$/, "")) : row.line.replace(/\r?\n$/, "")}
              {!row.line.endsWith("\n") ? <span className="recovery-eof"> {i18n.t("(no final newline)")}</span> : row.line.endsWith("\r\n") ? <span className="recovery-eof"> CRLF</span> : null}
            </code>
          </div>)}
        </div>)}
      </div>
    </> : null}
  </section>;
}

/** A missing file is independent of whether the comparison could finish. */
export function MissingFileNotice({ result, diff, recovery = false }: {
  result?: Comparison; diff?: RecoveryDiff; recovery?: boolean;
}) {
  if (!result?.missing) return null;
  return <p role="status">{i18n.t(diff && !result.failure
    ? recovery ? "File missing. All recovered content is shown as added." : "File missing. All content Save would write is shown as added."
    : "File missing.")}</p>;
}
