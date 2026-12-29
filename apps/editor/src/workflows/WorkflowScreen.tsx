import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { WorkflowRun, WorkflowSummary } from "../../shared/workflows.ts";
import { Button } from "../components/ui/button.tsx";
import { Section } from "../components/ui/row.tsx";
import { EmptyState, ScreenLayout } from "../components/ui/screen-parts.tsx";
import { ScreenFrame } from "../components/ui/task-header.tsx";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { changeWorkflow, readWorkflows, type WorkflowChange } from "./workflow-requests.ts";
import { WorkflowDefinitionRow } from "./WorkflowDefinitionRow.tsx";
import { WorkflowEditor } from "./WorkflowEditor.tsx";
import { RunActions, RunDetails, RunRow, RunStatus, useWorkflowOperationNames, WaitingList } from "./WorkflowRuns.tsx";
import { WorkflowStartDialog } from "./WorkflowStartDialog.tsx";
import { VISIBLE_POLL_INTERVAL, type useWorkflowRuns } from "./useWorkflowRuns.ts";
import "./workflows.css";

export function WorkflowScreen({ client, active, data, openAssistant, openConversation, openOutput }: {
  client: HostClient; active: boolean; data: ReturnType<typeof useWorkflowRuns>;
  openAssistant?: (control: HTMLElement) => void;
  openConversation?: (id: string, control: HTMLElement) => void;
  openOutput(path: string): void;
}) {
  useTranslation();
  const { runs, unavailable, revision, perform, pending } = data;
  const [definitions, setDefinitions] = useState<WorkflowSummary[]>();
  const [definitionError, setDefinitionError] = useState(false);
  const [definitionRevision, refreshDefinitions] = useReducer(value => value + 1, 0);
  const definitionRead = useRef<AbortController>(null);
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<WorkflowRun>();
  const [detailError, setDetailError] = useState(false);
  const [starting, setStarting] = useState<{ workflow: WorkflowSummary; opener: HTMLElement }>();
  const [runAfterSave, setRunAfterSave] = useState<string>();
  const [startReadFailed, setStartReadFailed] = useState(false);
  const [editing, setEditing] = useState<"new" | WorkflowSummary>();
  const editOpener = useRef<string>(undefined);
  const editorIds = useId();
  const lastRow = useRef<HTMLElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const listPosition = useRef(0);
  const surface = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!active || !data.windowVisible || unavailable) return;
    const abort = new AbortController();
    definitionRead.current = abort;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const { workflows } = await readWorkflows(client, { action: "list" }, abort.signal);
        if (!abort.signal.aborted) { setDefinitions(workflows); setDefinitionError(false); }
      } catch {
        if (!abort.signal.aborted) setDefinitionError(true);
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(poll, VISIBLE_POLL_INTERVAL);
      }
    };
    void poll();
    return () => { clearTimeout(timer); abort.abort(); };
  }, [active, client, data.windowVisible, definitionRevision, revision, unavailable]);

  async function setEnablement(id: string, enabled: boolean) {
    try {
      await changeWorkflow(client, { action: enabled ? "enable" : "disable", id });
      // Discard a list read started before this write was confirmed.
      definitionRead.current?.abort();
      setDefinitions(previous => previous?.map(workflow => workflow.id === id
        ? { ...workflow, enabled, nextRunAt: enabled ? workflow.nextRunAt : undefined } : workflow));
    } finally {
      refreshDefinitions();
    }
  }

  const summary = runs?.find(item => item.id === selected);
  const detailSummary = editing && editing !== "new" ? runs?.find(item => item.workflow === editing.id) : summary;
  useEffect(() => {
    if (!active || !detailSummary || unavailable) return;
    const abort = new AbortController();
    void readWorkflows(client, { action: "run-show", run: detailSummary.id }, abort.signal).then(({ run }) => {
      if (!abort.signal.aborted) { setDetail(run); setDetailError(false); }
    }).catch(() => { if (!abort.signal.aborted) setDetailError(true); });
    return () => abort.abort();
  }, [active, client, detailSummary, revision, unavailable]);

  useLayoutEffect(() => {
    if (selected) {
      surface.current?.scrollTo(0, 0);
      detailHeading.current?.focus({ preventScroll: true });
    } else if (lastRow.current) {
      surface.current?.scrollTo(0, listPosition.current);
      lastRow.current.focus({ preventScroll: true });
      lastRow.current = null;
    }
  }, [selected]);
  useLayoutEffect(() => {
    if (editing) surface.current?.scrollTo(0, 0);
    else if (editOpener.current) {
      surface.current?.scrollTo(0, listPosition.current);
      (document.getElementById(editOpener.current) ?? document.getElementById(editorIds))?.focus({ preventScroll: true });
      editOpener.current = undefined;
    }
  }, [editing, editorIds]);

  function edit(workflow: "new" | WorkflowSummary) {
    editOpener.current = workflow === "new" ? editorIds : editorIds + workflow.id;
    listPosition.current = surface.current?.scrollTop ?? 0;
    setDetail(undefined);
    setDetailError(false);
    setStartReadFailed(false);
    setEditing(workflow);
  }

  const disabled = pending || unavailable || !!runAfterSave;
  function startWorkflow(workflow: WorkflowSummary, opener: HTMLElement) {
    setStartReadFailed(false);
    if (workflow.triggerInputs.length) setStarting({ workflow, opener });
    else void perform({ action: "start", id: workflow.id }).then(({ runId }) => {
      if (runId) openRun(runId, opener);
    });
  }

  function openRun(id: string, control: HTMLElement) {
    lastRow.current = control;
    listPosition.current = surface.current?.scrollTop ?? 0;
    setDetail(undefined);
    setDetailError(false);
    setSelected(id);
  }

  const operations = useWorkflowOperationNames(client, active && !editing && !selected && !!runs?.some(run => run.operation));
  const primaryApproval = runs?.find(run => run.state === "waiting")?.id;
  const create = <Button id={editorIds} variant={primaryApproval ? "outline" : "default"} size="sm"
    disabled={unavailable} onClick={() => edit("new")}><Plus />{i18n.t("New workflow")}</Button>;
  const change = (action: WorkflowChange) => { void perform(action); };
  useEffect(() => {
    if (!runAfterSave || (!definitions && !definitionError && !unavailable)) return;
    const workflow = definitions?.find(item => item.id === runAfterSave);
    const opener = document.getElementById(editorIds + runAfterSave);
    if (workflow && opener && !pending && !unavailable) startWorkflow(workflow, opener);
    else setStartReadFailed(true);
    setRunAfterSave(undefined);
  }, [runAfterSave, definitions, definitionError, unavailable, pending, editorIds]);
  return <PanelScroll viewport={<section ref={surface} className="task-surface workflow-surface" aria-label={i18n.t("Workflows")} />}>
    <ScreenFrame title={i18n.t("Workflows")}>
      {editing ? <WorkflowEditor client={client} active={active} id={editing === "new" ? undefined : editing.id}
        lastRun={!unavailable && !detailError && detail?.id === detailSummary?.id ? detail : undefined} openOutput={openOutput}
        name={editing === "new" ? undefined : editing.name}
        autoStartEnabled={editing !== "new" && (definitions?.find(workflow => workflow.id === editing.id)?.enabled ?? editing.enabled)}
        hasLiveRun={editing !== "new" && !!runs?.some(run => run.workflow === editing.id && ["running", "queued", "waiting"].includes(run.state))}
        runDisabled={disabled} close={() => setEditing(undefined)} changed={({ run, removed, automaticStartDisabledFor } = {}) => {
          definitionRead.current?.abort();
          setStartReadFailed(false);
          if (run) {
            setDefinitions(undefined);
            setDefinitionError(false);
            setRunAfterSave(run);
          }
          if (removed && editing !== "new") setDefinitions(previous => previous?.filter(workflow => workflow.id !== editing.id));
          if (automaticStartDisabledFor) data.noteAutomaticStartDisabled(automaticStartDisabledFor);
          refreshDefinitions();
          setEditing(undefined);
        }} /> : <ScreenLayout back={selected ? { label: i18n.t("Runs"), onBack: () => setSelected(undefined) } : undefined}
        details={selected ? summary?.name : undefined}
        status={selected && summary ? <RunStatus state={summary.state} variant="tinted" /> : undefined}
        actions={selected && summary ? <div className="workflow-actions"><RunActions run={summary} change={change} disabled={disabled} /></div> : !selected && definitions?.length ? create : undefined}>
        <div className="workflow-content" hidden={Boolean(selected)}>
          {unavailable ? <InPlaceStatus tone="error">{i18n.t("Workflow information is unavailable.")}</InPlaceStatus> : null}
          <WaitingList client={client} active={active && !selected} open={openRun} openOutput={openOutput}
            primaryApproval={primaryApproval} runs={runs ?? []} change={change} disabled={disabled} openConversation={openConversation} />
          {startReadFailed && <InPlaceStatus tone="error">{i18n.t("Workflow saved. Start it from the flow list.")}</InPlaceStatus>}
          {definitionError && <InPlaceStatus tone="error">{i18n.t("The workflow list is unavailable.")}</InPlaceStatus>}
          {definitions ? <Section title={i18n.t("Flows")}>
            {definitions.length ? definitions.map(workflow =>
              <WorkflowDefinitionRow key={workflow.id} workflow={workflow} editId={editorIds + workflow.id} onEdit={() => edit(workflow)}
                runDisabled={disabled || definitionError}
                switchDisabled={unavailable || definitionError} onEnablement={setEnablement} onRun={opener => startWorkflow(workflow, opener)} />) : <EmptyState title={i18n.t("No workflows")}
              action={<div className="workflow-actions">{create}{openAssistant && <Button size="sm" variant="outline" onClick={event => openAssistant(event.currentTarget)}>{i18n.t("Open Assistant")}</Button>}</div>} />}
          </Section> : definitionError ? null
            : !unavailable ? <InPlaceStatus>{i18n.t("Loading…")}</InPlaceStatus> : null}
          {runs && (runs.length > 0 || Boolean(definitions?.length)) && <Section title={i18n.t("Runs")}>
            {runs.length ? runs.map(run => <RunRow key={run.id} run={run} operations={operations} client={client} active={active && !selected}
              change={change} disabled={disabled} open={control => openRun(run.id, control)} />) : <InPlaceStatus>{i18n.t("No runs")}</InPlaceStatus>}
          </Section>}
        </div>
        {selected && <div className="workflow-content">
          <h2 ref={detailHeading} tabIndex={-1} className="sr-only">{i18n.t("Run details")}</h2>
          {unavailable || detailError ? <InPlaceStatus tone="error">{i18n.t("Run details are unavailable.")}</InPlaceStatus>
            : detail?.id === selected ? <RunDetails run={detail} summary={summary} change={change}
              disabled={disabled} openOutput={openOutput} openConversation={openConversation} client={client} active={active} /> : <InPlaceStatus>{i18n.t("Loading…")}</InPlaceStatus>}
        </div>}
      </ScreenLayout>}
      {starting && <WorkflowStartDialog workflow={starting.workflow} opener={starting.opener} client={client}
        pending={pending} close={() => setStarting(undefined)}
        start={async input => {
          const { applied, issue, runId } = await perform({ action: "start", id: starting.workflow.id, input }, true);
          if (applied) setStarting(undefined);
          if (runId) openRun(runId, starting.opener);
          return issue;
        }} />}
    </ScreenFrame>
  </PanelScroll>;
}
