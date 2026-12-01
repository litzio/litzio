import type { ReactNode } from "react";
import { Check, Circle, LoaderCircle, Minus, X } from "lucide-react";
import { PLUGIN_APPLY_LABELS, PLUGIN_APPLY_STAGES, type PluginApplyProgress, type PluginApplyStage } from "../shared/plugin-apply-progress.ts";
import { i18n } from "./i18n.ts";

export function PluginApplySteps({ progress, errorText, catalog = false }: { progress: PluginApplyProgress; errorText?: ReactNode; catalog?: boolean }) {
  const stages: readonly PluginApplyStage[] = progress.action === "publish"
    ? PLUGIN_APPLY_STAGES.filter(stage => stage !== "replacing" && stage !== "restarting")
    : catalog ? PLUGIN_APPLY_STAGES.filter(stage => stage !== "dependencies" && stage !== "packaging" && stage !== "publishing") : PLUGIN_APPLY_STAGES;
  const current = progress.stages.at(-1)!;
  const elapsed = Math.max(0, Math.floor(((progress.finishedAt ?? Date.now()) - progress.stageStartedAt) / 1000));
  const size = current === "publishing" && progress.upload ? { received: progress.upload.sent, total: progress.upload.total } : progress.download;
  const bytes = (value: number) => new Intl.NumberFormat(i18n.language, {
    style: "unit", unit: value < 1_000_000 ? "kilobyte" : "megabyte", maximumFractionDigits: 1,
  }).format(value / (value < 1_000_000 ? 1_000 : 1_000_000));
  const metric = (current === "downloading" || current === "publishing") && size && size.received > 0
    ? size.total ? `${bytes(size.received)} / ${bytes(size.total)}` : bytes(size.received)
    : elapsed > 0 ? i18n.t("{{seconds}} s", { seconds: elapsed }) : undefined;
  return <div className="plugin-apply">
    <ol className="plugin-apply-stages" role="list" aria-label={i18n.t("Plugin apply progress")}>
      {stages.filter(stage => progress.willRestart || stage !== "restarting").map(stage => {
        const state = stage === current ? progress.error ? "failed" : "active"
          : progress.stages.includes(stage) ? "done" : stages.indexOf(stage) < stages.indexOf(current) ? "skipped" : "waiting";
        const Icon = { done: Check, active: LoaderCircle, failed: X, skipped: Minus, waiting: Circle }[state];
        const label = i18n.t(PLUGIN_APPLY_LABELS[stage]);
        const status = i18n.t(({ done: "Completed", active: "In progress", failed: "Failed", skipped: "Skipped", waiting: "Waiting" } as const)[state]);
        return <li key={stage} data-state={state} aria-current={stage === current ? "step" : undefined} title={`${label} · ${status}`}>
          <Icon aria-hidden="true" className={state === "active" ? "motion-safe:animate-spin" : undefined} />
          <span className="plugin-apply-label">{label}</span><span className="sr-only"> · {status}</span>
        </li>;
      })}
    </ol>
    <span className="sr-only" role="status">{i18n.t(PLUGIN_APPLY_LABELS[current])}{progress.error ? ` · ${i18n.t("Failed")}` : ""}</span>
    {progress.error ? <span className="plugin-apply-error">{errorText ?? progress.error}</span>
      : metric ? <span className="plugin-apply-metric">{metric}</span> : null}
  </div>;
}
