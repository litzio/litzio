import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Row } from "../components/ui/row.tsx";
import { Status } from "../components/ui/status.tsx";
import { Button } from "../components/ui/button.tsx";
import { useNotifications } from "../components/ui/notification-center.tsx";
import { useHostClient } from "../host-context.tsx";
import { i18n } from "../i18n.ts";

type Usage = { entries: number; bytes: number; maxBytes: number };

/** Decimal units, as plugin download progress shows sizes. */
function size(value: number) {
  const [unit, scale] = value < 1e6 ? ["kilobyte", 1e3] : value < 1e9 ? ["megabyte", 1e6] : ["gigabyte", 1e9];
  return new Intl.NumberFormat(i18n.language, { style: "unit", unit, maximumFractionDigits: 1 }).format(value / scale);
}

/** Reads the Host cache when Settings opens and after clearing; it never polls. */
export function TimeseriesCacheSettings({ label }: { label: ReactNode }) {
  const { t } = useTranslation();
  const client = useHostClient();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const [clearProblem, setClearProblem] = useState("");
  const call = async (body: object) => {
    const response = await client.request("/api/timeseries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || response.statusText);
    return value;
  };
  const read = async () => {
    try { setUsage(await call({ action: "cache-info" })); setReadFailed(false); }
    catch { setReadFailed(true); }
  };
  useEffect(() => { void read(); }, [client]);
  useNotifications([
    ...(skipped ? [{ id: `timeseries-cache-skipped:${skipped}`, severity: "info" as const, message: t("timeseriesCacheSkipped", { count: skipped }) }] : []),
    ...(clearProblem ? [{ id: `timeseries-cache-clear:${clearProblem}`, severity: "error" as const, message: `${t("Could not clear the time series cache.")} ${clearProblem}` }] : []),
  ]);
  return <Row label={label} testId="timeseries-cache">
    <span className={usage ? "type-value-name" : "type-body"} role="status" data-testid="timeseries-cache-usage">
      {usage ? `${size(usage.bytes)} / ${size(usage.maxBytes)}`
        : <Status variant="plain" tone={readFailed ? "error" : "progress"} label={readFailed ? t("Could not read") : t("Loading…")} />}
    </span>
    <Button size="sm" variant="outline" disabled={busy || !usage} onClick={async () => {
      setBusy(true); setSkipped(0); setClearProblem("");
      try { setSkipped((await call({ action: "cache-clear", all: true })).skipped); }
      catch (error) { setClearProblem(error instanceof Error ? error.message : String(error)); }
      await read();
      setBusy(false);
    }}>{t("Clear cache")}</Button>
  </Row>;
}
