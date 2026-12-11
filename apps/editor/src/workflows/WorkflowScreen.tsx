import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WorkflowRun, WorkflowSummary } from "../../shared/workflows.ts";
import { Button } from "../components/ui/button.tsx";
import { Row, Section } from "../components/ui/row.tsx";
import { EmptyState, ScreenLayout } from "../components/ui/screen-parts.tsx";
import { ScreenFrame } from "../components/ui/task-header.tsx";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { readWorkflows, type WorkflowChange } from "./workflow-requests.ts";
import { RunActions, RunDetails, RunRow, RunStatus, WaitingList } from "./WorkflowRuns.tsx";
import { WorkflowStartDialog } from "./WorkflowStartDialog.tsx";
import type { useWorkflowRuns } from "./useWorkflowRuns.ts";
import "./workflows.css";

export function WorkflowScreen({ client, active, data, openAssistant, openConversation }: {
  client: HostClient; active: boolean; data: ReturnType<typeof useWorkflowRuns>;
  openAssistant?: (control: HTMLElement) => void;
  openConversation?: (id: string, control: HTMLElement) => void;
}) {
  useTranslation();
  const { runs, unavailable, revision, perform, pending } = data;
  const [definitions, setDefinitions] = useState<WorkflowSummary[]>();
  const [definitionError, setDefinitionError] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<WorkflowRun>();
  const [detailError, setDetailError] = useState(false);
  const [starting, setStarting] = useState<{ workflow: WorkflowSummary; opener: HTMLElement }>();
  const lastRow = useRef<HTMLButtonElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const listPosition = useRef(0);
  const surface = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!active || unavailable) return;
    const abort = new AbortController();
    void readWorkflows(client, { action: "list" }, abort.signal).then(({ workflows }) => {
      if (!abort.signal.aborted) { setDefinitions(workflows); setDefinitionError(false); }
    }).catch(() => { if (!abort.signal.aborted) setDefinitionError(true); });
    return () => abort.abort();
  }, [active, client, revision, unavailable]);

  const summary = runs?.find(item => item.id === selected);
  useEffect(() => {
    if (!active || !summary || unavailable) return;
    const abort = new AbortController();
    void readWorkflows(client, { action: "run-show", run: summary.id }, abort.signal).then(({ run }) => {
      if (!abort.signal.aborted) { setDetail(run); setDetailError(false); }
    }).catch(() => { if (!abort.signal.aborted) setDetailError(true); });
    return () => abort.abort();
  }, [active, client, summary, revision, unavailable]);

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

  const disabled = pending || unavailable;
  const change = (action: WorkflowChange) => { void perform(action); };
  return <section ref={surface} className="task-surface workflow-surface" aria-label={i18n.t("Workflows")}>
    <ScreenFrame title={i18n.t("Workflows")}>
      <ScreenLayout back={selected ? { label: i18n.t("Runs"), onBack: () => setSelected(undefined) } : undefined}
        details={selected ? summary?.name : undefined}
        status={selected && summary ? <RunStatus state={summary.state} /> : undefined}
        actions={selected && summary ? <div className="workflow-actions"><RunActions run={summary} change={change} disabled={disabled} /></div> : undefined}>
        <div className="workflow-content" hidden={Boolean(selected)}>
          {unavailable ? <InPlaceStatus tone="error">{i18n.t("Workflow information is unavailable.")}</InPlaceStatus> : null}
          <WaitingList runs={runs ?? []} change={change} disabled={disabled} openConversation={openConversation} />
          {definitionError ? <InPlaceStatus tone="error">{i18n.t("The workflow list is unavailable.")}</InPlaceStatus>
            : definitions?.length ? <Section title={i18n.t("Flows")}>{definitions.map(workflow =>
              <Row key={workflow.id} label={workflow.name} description={i18n.t("{{count}} steps", { count: workflow.steps.length })}>
                <Button variant="outline" size="sm" aria-label={i18n.t("Run {{name}}", { name: workflow.name })}
                  disabled={disabled} onClick={event => {
                    if (workflow.triggerInputs.length) setStarting({ workflow, opener: event.currentTarget });
                    else change({ action: "start", id: workflow.id });
                  }}>{i18n.t("Run")}</Button>
              </Row>)}</Section>
            : definitions ? <EmptyState title={i18n.t("No workflows")} description={i18n.t("Ask the Assistant to create a workflow or register one with the CLI.")}
              action={openAssistant && <Button size="sm" variant="outline" onClick={event => openAssistant(event.currentTarget)}>{i18n.t("Open Assistant")}</Button>} />
            : !unavailable ? <InPlaceStatus>{i18n.t("Loading…")}</InPlaceStatus> : null}
          {runs && (runs.length > 0 || Boolean(definitions?.length)) && <Section title={i18n.t("Runs")}>
            {runs.length ? runs.map(run => <RunRow key={run.id} run={run} client={client} active={active && !selected}
              change={change} disabled={disabled} open={control => {
                lastRow.current = control;
                listPosition.current = surface.current?.scrollTop ?? 0;
                setDetail(undefined);
                setDetailError(false);
                setSelected(run.id);
              }} />) : <InPlaceStatus>{i18n.t("No runs")}</InPlaceStatus>}
          </Section>}
        </div>
        {selected && <div className="workflow-content">
          <h2 ref={detailHeading} tabIndex={-1} className="sr-only">{i18n.t("Run details")}</h2>
          {unavailable || detailError ? <InPlaceStatus tone="error">{i18n.t("Run details are unavailable.")}</InPlaceStatus>
            : detail?.id === selected ? <RunDetails run={detail} /> : <InPlaceStatus>{i18n.t("Loading…")}</InPlaceStatus>}
        </div>}
      </ScreenLayout>
      {starting && <WorkflowStartDialog workflow={starting.workflow} opener={starting.opener} client={client}
        pending={pending} close={() => setStarting(undefined)}
        start={async input => {
          const { applied, issue } = await perform({ action: "start", id: starting.workflow.id, input }, true);
          if (applied) setStarting(undefined);
          return issue;
        }} />}
    </ScreenFrame>
  </section>;
}
