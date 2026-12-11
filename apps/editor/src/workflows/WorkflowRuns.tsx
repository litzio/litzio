import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { WorkflowRun, WorkflowRunState, WorkflowRunSummary, WorkflowStepRecord } from "../../shared/workflows.ts";
import { Button } from "../components/ui/button.tsx";
import { Row, Section } from "../components/ui/row.tsx";
import { Status } from "../components/ui/status.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { WorkflowMap } from "./WorkflowMap.tsx";
import { readWorkflowOperationNames, stepName, type WorkflowOperationName } from "./workflow-editor-model.ts";
import { readWorkflows, type WorkflowChange } from "./workflow-requests.ts";

const states = {
  queued: ["Queued", "neutral"],
  running: ["Running", "progress"],
  waiting: ["Waiting for approval", "warning"],
  succeeded: ["Succeeded", "ok"],
  failed: ["Failed", "error"],
  cancelled: ["Cancelled", "neutral"],
  interrupted: ["Interrupted", "warning"],
} as const satisfies Record<WorkflowRunState, readonly [string, string]>;

export function RunStatus({ state }: { state: WorkflowRunState }) {
  const [label, tone] = states[state];
  return <Status variant="plain" label={i18n.t(label)} tone={tone} />;
}

export function formatWorkflowTime(start: Date) {
  const today = start.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(i18n.language, { dateStyle: today ? undefined : "medium", timeStyle: "short" }).format(start);
}

function WorkflowTime({ value, endedAt }: { value: string; endedAt?: string }) {
  const start = new Date(value);
  const seconds = endedAt ? Math.max(0, Math.floor((Date.parse(endedAt) - start.getTime()) / 1000)) : undefined;
  const duration = seconds === undefined ? undefined : new Intl.NumberFormat(i18n.language, {
    style: "unit", unit: seconds < 60 ? "second" : "minute", unitDisplay: "short",
  }).format(seconds < 60 ? seconds : Math.floor(seconds / 60));
  return <><time className="type-helper workflow-time" dateTime={value}>{formatWorkflowTime(start)}</time>{duration && <span>{duration}</span>}</>;
}

export type ChangeRun = (change: WorkflowChange) => void;

export function RunActions({ run, change, disabled, approvalOnly = false }: {
  run: WorkflowRunSummary; change: ChangeRun; disabled: boolean; approvalOnly?: boolean;
}) {
  const { id, step, state } = run;
  const approval = approvalOnly && state === "waiting" && step;
  const cancellable = state === "queued" || state === "running" || state === "waiting";
  const retryable = state === "failed" || state === "cancelled" || state === "interrupted";
  return <>{approval && <>
    <Button variant="outline" size="sm" disabled={disabled} onClick={() => change({ action: "approve", run: id, step })}>{i18n.t("Approve")}</Button>
    <Button variant="outline" size="sm" disabled={disabled} onClick={() => change({ action: "reject", run: id, step })}>{i18n.t("Reject")}</Button>
  </>}
    {!approvalOnly && cancellable && <Button variant="outline" size="sm" disabled={disabled}
      onClick={() => change({ action: "cancel", run: id })}>{i18n.t("Cancel run")}</Button>}
    {!approvalOnly && retryable && <Button variant="outline" size="sm" disabled={disabled}
      onClick={() => change({ action: "retry", run: id })}>{i18n.t("Run again")}</Button>}
  </>;
}

export function WaitingList({ runs, change, disabled, openConversation }: {
  runs: WorkflowRunSummary[]; change: ChangeRun; disabled: boolean;
  openConversation?: (id: string, control: HTMLElement) => void;
}) {
  const waiting = runs.filter(run => run.state === "waiting" || run.state === "running" && run.assistant?.waitingFor);
  return waiting.length ? <Section title={i18n.t("Waiting for you")}>{waiting.map(run => {
    const assistant = run.state === "running" ? run.assistant : undefined;
    const title = assistant ? i18n.t(assistant.waitingFor === "permission" ? "Permission request" : "Assistant question")
      : run.title || i18n.t("Waiting for approval");
    return <Row key={run.id} label={title} description={
      <div className="workflow-meta"><span>{run.name}</span>{run.startedAt && <WorkflowTime value={run.startedAt} />}
        {run.message && <span className="workflow-approval-message">{run.message}</span>}</div>
    }><div className="workflow-actions">{assistant
      ? <Button variant="outline" size="sm" disabled={disabled || !openConversation}
        onClick={event => openConversation?.(assistant.conversationId, event.currentTarget)}>{i18n.t("Open conversation")}</Button>
      : <RunActions run={run} change={change} disabled={disabled} approvalOnly />}</div></Row>;
  })}</Section> : null;
}

export function RunRow({ run, client, active, change, disabled, open }: {
  run: WorkflowRunSummary; client: HostClient; active: boolean; change: ChangeRun; disabled: boolean;
  open(control: HTMLButtonElement): void;
}) {
  const { id, state, endedAt } = run;
  const [failure, setFailure] = useState<{ endedAt?: string; message?: string }>();
  useEffect(() => {
    if (!active || state !== "failed" || (failure && failure.endedAt === endedAt)) return;
    const abort = new AbortController();
    // The run summary carries the failing step. Read the work's error from its durable detail once.
    void readWorkflows(client, { action: "run-show", run: id }, abort.signal).then(({ run }) => {
      if (!abort.signal.aborted && run.endedAt === endedAt) {
        setFailure({ endedAt, message: run.steps.find(step => step.state === "failed")?.error?.message });
      }
    }).catch(() => {});
    return () => abort.abort();
  }, [active, client, endedAt, failure, id, state]);
  const reason = state === "failed" && failure?.endedAt === endedAt ? failure?.message : undefined;
  const detail = reason || run.title || run.step;
  return <Row label={<Button variant="ghost" size="sm" className="workflow-run-link" onClick={event => open(event.currentTarget)}>
    {run.name}
  </Button>} description={<div className="workflow-meta">
    <RunStatus state={run.state} />
    {detail && <Tooltip><TooltipTrigger render={<span className="workflow-clip" tabIndex={0} />}>{detail}</TooltipTrigger>
      <TooltipContent>{detail}</TooltipContent></Tooltip>}
    <WorkflowTime value={run.createdAt} />
  </div>}><div className="workflow-actions"><RunActions run={run} change={change} disabled={disabled} /></div></Row>;
}

function ResultValue({ value }: { value: unknown }) {
  if (value === null) return <span>{i18n.t("No value")}</span>;
  if (Array.isArray(value)) return <ul className="workflow-result-list">{value.map((item, index) => <li key={index}><ResultValue value={item} /></li>)}</ul>;
  if (typeof value === "object" && value) return <dl className="workflow-result-object">{Object.entries(value).map(([key, item]) =>
    <div key={key}><dt className="type-value-name">{key}</dt><dd><ResultValue value={item} /></dd></div>)}</dl>;
  return <span>{String(value)}</span>;
}

export function RunDetails({ run, client, active }: { run: WorkflowRun; client: HostClient; active: boolean }) {
  const [catalog, setCatalog] = useState<{ client: HostClient; operations: WorkflowOperationName[] }>();
  const hasPluginStep = run.definition.steps.some(step => step.kind === "plugin");
  useEffect(() => {
    if (!active || !hasPluginStep) return;
    const abort = new AbortController();
    void readWorkflowOperationNames(client, abort.signal).then(operations => {
      if (!abort.signal.aborted) setCatalog({ client, operations });
    }).catch(() => {
      if (!abort.signal.aborted) setCatalog(undefined);
    });
    return () => abort.abort();
  }, [active, client, hasPluginStep]);

  const operations = catalog?.client === client ? catalog.operations : [];
  const records = new Map(run.steps.map(step => [step.id, step]));
  const mapSteps = run.definition.steps.map(step => {
    const record = records.get(step.id);
    return { id: step.id, kind: step.kind, label: record?.title?.trim() || stepName(step, operations, step.id),
      status: record && <RunStatus state={record.state} /> };
  });
  const names = new Map(mapSteps.map(step => [step.id, step.label]));
  const start = run.triggerKind === "folder" ? "Folder arrival" : run.triggerKind === "schedule" ? "Schedule" : "Manual";
  return <div className="workflow-run-details">
    <WorkflowMap start={i18n.t(start)} steps={mapSteps} />
    <Section title={i18n.t("Steps")}>{run.steps.map(step =>
      <Row key={step.id} label={names.get(step.id) ?? step.id}
        description={<div className="workflow-meta">
          <RunStatus state={step.state} />
          {step.startedAt && <WorkflowTime value={step.startedAt} endedAt={step.endedAt} />}
          {step.error && <span className="workflow-approval-message">{step.error.message}</span>}
          {step.message && <span className="workflow-approval-message">{step.message}</span>}
        </div>}>{step.result !== undefined && <div className="workflow-result type-body">
          <span className="type-value-name">{i18n.t("Step result")}</span><ResultValue value={step.result} />
        </div>}</Row>
    )}</Section>
  </div>;
}

export function LastStepResult({ step, openOutput }: { step: WorkflowStepRecord; openOutput(path: string): void }) {
  const paths = new Set<string>();
  function collect(value: unknown) {
    if (typeof value === "string" && /^(?:\/(?!\/)|[a-z]:[/\\]|\\\\[^\\]+\\)[^\r\n\0]+$/iu.test(value)) paths.add(value);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  }
  collect(step.result);
  return <details className="workflow-last-result">
    <summary className="type-control"><ChevronRight aria-hidden="true" />{i18n.t("Last result")}</summary>
    <div className="workflow-last-result-content">
      <div className="workflow-meta">
        <RunStatus state={step.state} />
        {step.endedAt && <time className="type-helper" dateTime={step.endedAt}>
          {i18n.t("Ended at {{time}}", { time: formatWorkflowTime(new Date(step.endedAt)) })}
        </time>}
      </div>
      {step.title && <div className="type-item-name">{step.title}</div>}
      {step.message && <div className="workflow-approval-message">{step.message}</div>}
      {[...paths].map(path => <Button key={path} type="button" size="sm" variant="ghost"
        className="workflow-output-link" onClick={() => openOutput(path)}>{path}</Button>)}
    </div>
  </details>;
}
