import { useEffect, useState } from "react";
import { i18n } from "../i18n.ts";
import { info, query, QueryError, type Info, type Source } from "./api.ts";
import type { Range } from "./geometry.ts";

export function problem(error: unknown) {
  if (error instanceof QueryError) {
    if (error.code === "changed") return i18n.t("The CSV changed. Reopen the file.");
    if (error.code === "csv") return i18n.t("Check CSV headers and fill every cell with a number.");
    if (error.code === "time") return i18n.t("Time values must increase within the safe numeric range.");
  }
  return i18n.t("Could not read the time series.");
}

export function useProgress(source: Source, initial: Info) {
  const [progress, setProgress] = useState({ initial, snapshot: initial });
  const snapshot = progress.initial === initial ? progress.snapshot : initial;
  const [error, setError] = useState("");
  useEffect(() => {
    if (snapshot.conversion.state === "ready") return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const next = await info(source, source.timeColumn, controller.signal);
        if (next.receipt.revision !== initial.receipt.revision) throw new QueryError("changed", "changed");
        if (!controller.signal.aborted) setProgress({ initial, snapshot: next });
      } catch (e) {
        if (!controller.signal.aborted) setError(problem(e));
      }
    }, 600);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [source, initial, snapshot]);
  return { snapshot, error };
}

// One independent request lifetime for the plot, constant filter and interval table.
// Keep the previous plot for reprojection but never present stale interval statistics.
export function useSeries<T>(source: Source, snapshot: Info, names: string[], range: Range, width?: number) {
  const [a, b] = range;
  const bytes = snapshot.conversion.bytes;
  const key = JSON.stringify([source.path, source.timeColumn, names, a, b, width, bytes]);
  const [result, setResult] = useState<{ key: string; data?: T[]; error?: string; converting?: boolean }>();

  useEffect(() => {
    if (!names.length || width === 0) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data: T[] = await query(source, snapshot, names, [a, b], width, controller.signal);
        if (!controller.signal.aborted) setResult({ key, data });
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
    ? result
    : { error: undefined, converting: false, data: width && width > 1 ? result?.data : undefined };
}
