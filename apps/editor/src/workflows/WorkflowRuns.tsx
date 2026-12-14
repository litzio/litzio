import { useEffect, useId, useState } from "react";
import { Check, ChevronRight, Circle, Clock, LoaderCircle, X, CircleAlert } from "lucide-react";
import type { WorkflowRun, WorkflowRunState, WorkflowRunSummary, WorkflowStepRecord } from "../../shared/workflows.ts";
import { Button } from "../components/ui/button.tsx";
import { Row, Section } from "../components/ui/row.tsx";
import { Status } from "../components/ui/status.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { kindIcons, WorkflowMap } from "./WorkflowMap.tsx";
import { displayStepName, readWorkflowOperationNames, stepKindLabel, stepName, type WorkflowOperationName } from "./workflow-editor-model.ts";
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

export function RunStatus({ state, variant = "plain" }: { state: WorkflowRunState; variant?: "plain" | "tinted" }) {
  const [label, tone] = states[state];
  return <Status variant={variant} label={i18n.t(label)} tone={tone} />;
}

function StepMarker({ state }: { state: WorkflowRunState }) {
  const Icon = { succeeded: Check, running: LoaderCircle, waiting: Clock, queued: Circle,
    failed: CircleAlert, interrupted: CircleAlert, cancelled: X }[state];
  // The adjacent Status supplies the accessible name in the disclosure.
  return <span className="workflow-marker" data-state={state} aria-hidden="true">
    <Icon className={state === "running" ? "motion-safe:animate-spin" : undefined} strokeWidth={3} />
  </span>;
}

export function formatWorkflowTime(start: Date) {
  const today = start.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(i18n.language, { dateStyle: today ? undefined : "medium", timeStyle: "short" }).format(start);
}

function formatDuration(start: number, end: number) {
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  return new Intl.NumberFormat(i18n.language, {
    style: "unit", unit: seconds < 60 ? "second" : "minute", unitDisplay: "short",
  }).format(seconds < 60 ? seconds : Math.floor(seconds / 60));
}

function WorkflowTime({ value, endedAt }: { value: string; endedAt?: string }) {
  const start = new Date(value);
  const duration = endedAt && formatDuration(start.getTime(), Date.parse(endedAt));
  return <><time className="type-helper workflow-time" dateTime={value}>{formatWorkflowTime(start)}</time>{duration && <span>{duration}</span>}</>;
}

function Elapsed({ since, queued }: { since: string; queued: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const duration = formatDuration(Date.parse(since), Date.now());
  return <span>{i18n.t(queued ? "Waiting in queue for {{duration}}" : "{{duration}} elapsed", { duration })}</span>;
}

type ChangeRun = (change: WorkflowChange) => void;

export function RunActions({ run, change, disabled, primary = false, approvalOnly = false }: {
  run: WorkflowRunSummary; change: ChangeRun; disabled: boolean; primary?: boolean; approvalOnly?: boolean;
}) {
  const { id, step, state } = run;
  const approval = approvalOnly && state === "waiting" && step;
  const cancellable = state === "queued" || state === "running" || state === "waiting";
  const retryable = state === "failed" || state === "cancelled" || state === "interrupted";
  return <>{approval && <>
    <Button variant={primary ? "default" : "outline"} size="sm" disabled={disabled} onClick={() => change({ action: "approve", run: id, step })}>{i18n.t("Approve")}</Button>
    <Button variant="outline" size="sm" disabled={disabled} onClick={() => change({ action: "reject", run: id, step })}>{i18n.t("Reject")}</Button>
  </>}
    {!approvalOnly && (cancellable || retryable) && <Tooltip>
      <TooltipTrigger render={<Button variant="outline" size="sm" disabled={disabled}
        onClick={() => change({ action: retryable ? "retry" : "cancel", run: id })} />}>
        {i18n.t(retryable ? "Run again" : "Cancel run")}
      </TooltipTrigger>
      <TooltipContent>{i18n.t(retryable ? "Resume at the first unfinished step and reuse earlier results."
        : "Plugin work may continue if the plugin does not support cancellation.")}</TooltipContent>
    </Tooltip>}
  </>;
}

type RunLinks = {
  openOutput(path: string): void;
  openConversation?: (id: string, control: HTMLElement) => void;
};

function WaitingFiles({ client, active, run, openOutput }: {
  client: HostClient; active: boolean; run: WorkflowRunSummary; openOutput(path: string): void;
}) {
  const [paths, setPaths] = useState<string[]>([]);
  const { id, step } = run;
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    void readWorkflows(client, { action: "run-show", run: id }, abort.signal).then(({ run }) => {
      if (!abort.signal.aborted && run.id === id) {
        const index = run.steps.findIndex(item => item.id === step);
        setPaths(index > 0 ? outputPaths(run.steps.slice(0, index).map(item => item.result)) : []);
      }
    }).catch(() => { if (!abort.signal.aborted) setPaths([]); });
    return () => abort.abort();
  }, [client, active, id, step]);
  return <OutputFiles paths={paths} openOutput={openOutput} />;
}

export function WaitingList({ runs, change, disabled, openConversation, client, active, open, openOutput, primaryApproval }: RunLinks & {
  client: HostClient; active: boolean; primaryApproval?: string;
  open(id: string, control: HTMLButtonElement): void;
  runs: WorkflowRunSummary[]; change: ChangeRun; disabled: boolean;
}) {
  const waiting = runs.filter(run => run.state === "waiting" || run.state === "running" && run.assistant?.waitingFor);
  return waiting.length ? <Section title={i18n.t("Waiting for you")}>{waiting.map(run => {
    const assistant = run.state === "running" ? run.assistant : undefined;
    const title = assistant ? i18n.t(assistant.waitingFor === "permission" ? "Permission request" : "Assistant question")
      : run.title || i18n.t("Waiting for approval");
    return <div className="workflow-review" key={run.id}><Row label={title} description={
      <div className="workflow-meta"><span>{run.name}</span>{run.startedAt && <WorkflowTime value={run.startedAt} />}
        {run.message && <span className="workflow-approval-message">{run.message}</span>}
        <WaitingFiles key={run.step} client={client} active={active} run={run} openOutput={openOutput} />
      </div>
    }><div className="workflow-actions">
      <Button variant="outline" size="sm" onClick={event => open(run.id, event.currentTarget)}>{i18n.t("Run details")}</Button>
      {assistant
      ? <Button variant="outline" size="sm" disabled={disabled || !openConversation}
        onClick={event => openConversation?.(assistant.conversationId, event.currentTarget)}>{i18n.t("Open conversation")}</Button>
      : <RunActions run={run} change={change} disabled={disabled} primary={primaryApproval === run.id} approvalOnly />}</div></Row></div>;
  })}</Section> : null;
}

export function useWorkflowOperationNames(client: HostClient, enabled: boolean) {
  const [catalog, setCatalog] = useState<{ client: HostClient; operations: WorkflowOperationName[] }>();
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    void readWorkflowOperationNames(client, abort.signal).then(operations => {
      if (!abort.signal.aborted) setCatalog({ client, operations });
    }).catch(() => {
      if (!abort.signal.aborted) setCatalog(undefined);
    });
    return () => abort.abort();
  }, [client, enabled]);

  return catalog?.client === client ? catalog.operations : [];
}

export function RunRow({ run, client, active, change, disabled, open, operations }: {
  operations: WorkflowOperationName[];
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
  const detail = reason || (run.step && displayStepName(run, operations, run.step));
  return <Row label={<Button variant="ghost" size="sm" className="workflow-run-link" onClick={event => open(event.currentTarget)}>
    <span>{run.name}</span><ChevronRight />
  </Button>} description={<div className="workflow-meta">
    {run.triggerLabel && <span className="type-item-name">{run.triggerLabel}</span>}
    <RunStatus state={run.state} />
    {["running", "waiting", "queued"].includes(state) && <>
      <span>{i18n.t("Step {{number}} of {{total}}", { number: run.stepNumber, total: run.stepCount })}</span>
      {active && (state === "queued" ? <Elapsed since={run.queuedAt} queued />
        : run.startedAt && <Elapsed since={run.startedAt} queued={false} />)}
    </>}
    {detail && <Tooltip><TooltipTrigger render={<span className="workflow-clip" tabIndex={0} />}>{detail}</TooltipTrigger>
      <TooltipContent>{detail}</TooltipContent></Tooltip>}
    <WorkflowTime value={run.createdAt} />
  </div>}><div className="workflow-actions"><RunActions run={run} change={change} disabled={disabled} /></div></Row>;
}

function outputPaths(result: unknown) {
  const paths = new Set<string>();
  function collect(value: unknown) {
    if (typeof value === "string" && /^(?:\/(?!\/)|[a-z]:[/\\]|\\\\[^\\]+\\)[^\r\n\0]+$/iu.test(value)) paths.add(value);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  }
  collect(result);
  return [...paths];
}

function OutputFiles({ paths, openOutput }: { paths: string[]; openOutput(path: string): void }) {
  return paths.length ? <div className="workflow-files">{paths.map(path =>
    <Tooltip key={path}><TooltipTrigger render={<Button type="button" size="sm" variant="ghost"
      className="workflow-output-link" onClick={() => openOutput(path)} />}>{path}</TooltipTrigger>
      <TooltipContent>{i18n.t("Open the current file at this path")}</TooltipContent></Tooltip>
  )}</div> : null;
}

function ResultValue({ value, expanded, openOutput }: { value: unknown; expanded?: boolean; openOutput?: RunLinks["openOutput"] }) {
  if (value === null) return <span>{i18n.t("No value")}</span>;
  if (!expanded && (typeof value === "string" ? value.length > 240 || value.split("\n").length > 5
    : typeof value === "object" && Object.keys(value).length > 8)) {
    return <details className="workflow-last-result"><summary className="type-control">
      <ChevronRight aria-hidden="true" />{i18n.t("Show full value")}</summary>
      <ResultValue value={value} expanded openOutput={openOutput} /></details>;
  }
  if (Array.isArray(value)) return value.length ? <ul className="workflow-result-list">{value.map((item, index) =>
    <li key={index}><ResultValue value={item} openOutput={openOutput} /></li>)}</ul> : <>[]</>;
  if (typeof value === "object") {
    const entries = Object.entries(value);
    const labels = new Map([["name", i18n.t("Name")], ["file", i18n.t("File")], ["output", i18n.t("Output")], ["references", i18n.t("References")]]);
    return entries.length ? <dl className="workflow-result-object">{entries.map(([key, item]) =>
      <div key={key}><dt className="type-value-name">{labels.get(key) ?? key}</dt>
        <dd><ResultValue value={item} openOutput={openOutput} /></dd></div>)}</dl> : <>{"{}"}</>;
  }
  if (openOutput && outputPaths(value).length) return <OutputFiles paths={[String(value)]} openOutput={openOutput} />;
  return <span>{String(value)}</span>;
}

export function RunDetails({ run, summary, client, active, change, disabled, openOutput, openConversation }: RunLinks & {
  run: WorkflowRun; summary?: WorkflowRunSummary; client: HostClient; active: boolean; change: ChangeRun; disabled: boolean;
}) {
  const prefix = useId();
  const operations = useWorkflowOperationNames(client, active && run.definition.steps.some(step => step.kind === "plugin"));
  const records = new Map(run.steps.map(step => [step.id, step]));
  const mapSteps = run.definition.steps.map(step => {
    const record = records.get(step.id);
    return { id: step.id, kind: step.kind, label: stepName(step, operations, step.id, record?.title),
      status: record && <RunStatus state={record.state} /> };
  });
  const start = run.triggerKind === "folder" ? "Folder arrival" : run.triggerKind === "schedule" ? "Schedule" : "Manual";
  const current = run.steps.findIndex(step => step.state !== "succeeded");
  const review = run.steps.find(step => step.state === "waiting");
  const files = outputPaths(run.steps.map(step => step.result));
  const initialCount = Object.keys(run.trigger).length;
  function openStep(id: string) {
    const row = document.getElementById(prefix + id);
    if (row instanceof HTMLDetailsElement) {
      row.open = true;
      row.querySelector("summary")?.focus({ preventScroll: true });
      row.scrollIntoView({ block: "start" });
    }
  }
  return <div className="workflow-run-details type-body">
    <div className="workflow-overview">
      <div className="workflow-meta type-helper">
        <span className="type-item-name">{i18n.t("Step {{number}} of {{total}}", {
          number: current < 0 ? run.steps.length : current + 1, total: run.steps.length,
        })}</span>
        {active && (run.state === "queued" ? <Elapsed since={run.queuedAt} queued />
          : (run.state === "running" || run.state === "waiting") && run.steps[current]?.startedAt &&
            <Elapsed since={run.steps[current].startedAt} queued={false} />)}
        <span>{i18n.t(start)}</span><WorkflowTime value={run.createdAt} />
      </div>
      {initialCount > 0 && <div className="workflow-result workflow-initial" data-multiple={initialCount > 1 || undefined}>
        <div className="type-item-name">{i18n.t("Initial values")}</div><ResultValue value={run.trigger} />
      </div>}
    </div>
    {review ? <section className="workflow-review" aria-label={review.title || i18n.t("Waiting for approval")}>
      <Row label={review.title || i18n.t("Waiting for approval")} description={<>
        {review.message && <div className="workflow-approval-message">{review.message}</div>}
        <OutputFiles paths={files} openOutput={openOutput} />
      </>}>
        {summary?.state === "waiting" && summary.step === review.id &&
          <div className="workflow-actions"><RunActions run={summary} disabled={disabled} change={change} approvalOnly primary /></div>}
      </Row>
    </section> : files.length > 0 && <Section title={i18n.t("Result files")}>
      <OutputFiles paths={files} openOutput={openOutput} />
    </Section>}
    <WorkflowMap start={i18n.t(start)} steps={mapSteps} currentStep={run.steps[current]?.id} openStep={openStep} />
    <Section title={i18n.t("Steps")}>{run.steps.map((step, index) => {
      const item = mapSteps[index]!;
      const conversation = step.assistant?.conversationId;
      const Icon = kindIcons[item.kind];
      const hasDetail = step.input !== undefined || step.result !== undefined || !!step.error || !!conversation;
      return <details className="workflow-run-step" id={prefix + step.id} key={step.id}
        open={["running", "failed", "interrupted"].includes(step.state) ||
          (step.state === "waiting" && hasDetail)}>
        <summary>
          <StepMarker state={step.state} />
          <span className="workflow-step-heading">
            <span className="workflow-meta type-item-name">{index + 1}. <Icon aria-label={stepKindLabel(item.kind)} /><span>{item.label}</span></span>
            {step.state === "succeeded" || step.state === "queued"
              ? <span className="sr-only">{i18n.t(states[step.state][0])}</span>
              : <RunStatus state={step.state} />}
          </span>
          {step.startedAt && <span className="workflow-meta workflow-step-time type-helper">
            <WorkflowTime value={step.startedAt} endedAt={step.endedAt} />
          </span>}
          <ChevronRight aria-hidden="true" />
        </summary>
        <div className="workflow-last-result-content">
          {step.error && <div className="workflow-result workflow-step-error">{step.error.message}
            <div>{i18n.t("Error code")} · {step.error.code}</div></div>}
          {step.message && <div className="workflow-approval-message">{step.message}</div>}
          {conversation && <div className="workflow-actions">
            <Button variant="outline" size="sm" disabled={!openConversation}
              onClick={event => openConversation?.(conversation, event.currentTarget)}>{i18n.t("Open conversation")}</Button>
          </div>}
          {step.input !== undefined && <div className="workflow-result workflow-step-input">
            <div className="type-item-name">{i18n.t("Step input")}</div><ResultValue value={step.input} /></div>}
          {step.result !== undefined && <div className="workflow-result">
            <div className="type-item-name">{i18n.t("Step result")}</div><ResultValue value={step.result} openOutput={openOutput} /></div>}
        </div>
      </details>;
    })}</Section>
  </div>;
}

export function LastStepResult({ step, openOutput }: { step: WorkflowStepRecord; openOutput(path: string): void }) {
  const paths = outputPaths(step.result);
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
      {paths.map(path => <Button key={path} type="button" size="sm" variant="ghost"
        className="workflow-output-link" onClick={() => openOutput(path)}>{path}</Button>)}
    </div>
  </details>;
}
