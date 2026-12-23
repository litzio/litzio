import { useEffect, useEffectEvent, useRef, useState } from "react";
import { i18n } from "../i18n.ts";
import { checkInput, info, query, QueryError, type Info, type Measurement, type Source } from "./api.ts";
import type { Range } from "./geometry.ts";

export function problem(error: unknown) {
  if (error instanceof QueryError) {
    if (error.code === "changed") return i18n.t("The input changed. Reopen the file.");
    if (error.code === "reader") return i18n.t("Check the reader and input files.");
    if (error.code === "settings" || error.code === "column") return i18n.t("Check the reading settings.");
    if (error.code === "csv") return error.message.trim() ? error.message : i18n.t("Check CSV headers, row widths and numeric signals.");
    if (error.code === "time") return error.message.trim() ? error.message : i18n.t("Time values must increase within the safe numeric range.");
  }
  return i18n.t("Could not read the time series.");
}

export function useProgress(source: Source, initial: Info) {
  const [progress, setProgress] = useState({ initial, snapshot: initial });
  const snapshot = progress.initial === initial ? progress.snapshot : initial;
  const [failure, setFailure] = useState<{ source: Source; message: string }>();
  const moved = snapshot.receipt.path !== source.path;
  useEffect(() => {
    if (!moved && snapshot.conversion.state === "ready") return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const next = await info(source, controller.signal);
        checkInput(snapshot, next, source.path);
        if (!controller.signal.aborted) setProgress({ initial, snapshot: next });
      } catch (e) {
        if (!controller.signal.aborted) setFailure({ source, message: problem(e) });
      }
    }, moved ? 0 : 600);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [source, initial, snapshot, moved]);
  return { snapshot, moved, error: failure?.source === source ? failure.message : undefined };
}

// One independent request lifetime for the plot and interval table.
// Keep the previous plot for reprojection but never present stale interval statistics.
export function useSeries<T>(source: Source, snapshot: Info, names: string[], range: Range, width?: number) {
  const [a, b] = range;
  const bytes = snapshot.conversion.bytes;
  const key = JSON.stringify([source.path, snapshot.receipt.revision, source.csv, source.timeColumn, names, a, b, width, bytes, snapshot.conversion.state, snapshot.reader && snapshot.groups.map(g => g.axis.end)]);
  const [result, setResult] = useState<{ key: string; range?: Range; data?: T[]; error?: string; converting?: boolean }>();

  useEffect(() => {
    if (snapshot.receipt.path !== source.path || !names.length || width === 0) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data: T[] = await query(source, snapshot, names, [a, b], width, controller.signal);
        if (!controller.signal.aborted) setResult({ key, range: [a, b], data });
      } catch (e) {
        if (controller.signal.aborted) return;
        setResult(
          e instanceof QueryError && e.code === "converting" ? { key, converting: true } : { key, error: problem(e) },
        );
      }
    }, 75);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [source, key]);
  return result?.key === key
    ? { ...result, pending: false }
    : { pending: !!names.length, error: undefined, converting: false, data: width ? result?.data : undefined, range: result?.range };
}

// Finish the current batch, then let interactive views go first. Publish the
// result atomically so the list doesn't move under a drag after each batch.
export function useConstants(source: Source, snapshot: Info, names: string[], full: Range, pending: boolean) {
  const [start, end] = full;
  const batchSize = 32;
  const [summary, setSummary] = useState<{ data?: Measurement[]; error?: string }>({});
  const busy = useEffectEvent(() => pending);
  const resume = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (!pending) resume.current?.();
  }, [pending]);
  useEffect(() => {
    if (snapshot.receipt.path !== source.path || snapshot.conversion.state !== "ready") return;
    const controller = new AbortController();
    const { signal } = controller;
    const rows: Measurement[] = [];
    async function measure() {
      for (let i = 0; i < names.length; i += batchSize) {
        if (busy()) {
          await new Promise<void>((resolve) => {
            resume.current = resolve;
          });
          if (signal.aborted) return;
          resume.current = undefined;
        }
        const batch = await query(source, snapshot, names.slice(i, i + batchSize), [start, end], undefined, signal);
        if (signal.aborted) return;
        rows.push(...batch);
      }
      setSummary({ data: rows });
    }
    measure().catch((error) => {
      if (!signal.aborted) setSummary({ error: problem(error) });
    });
    return () => {
      controller.abort();
      resume.current?.();
      resume.current = undefined;
    };
  }, [source, snapshot, names, start, end]);
  return summary;
}
