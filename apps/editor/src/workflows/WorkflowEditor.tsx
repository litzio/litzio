import { newBrowserUuid } from "../browser-uuid.ts";
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { WorkflowDefinition, WorkflowIssue, WorkflowRun } from "../../shared/workflows.ts";
import { Button } from "../components/ui/button.tsx";
import { DangerConfirmation } from "../components/ui/danger-confirmation.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../components/ui/dropdown-menu.tsx";
import { Input } from "../components/ui/input.tsx";
import { ScreenLayout } from "../components/ui/screen-parts.tsx";
import { Status } from "../components/ui/status.tsx";
import type { HostClient } from "../host-client.ts";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { messageText } from "../ui-message.ts";
import { WorkflowApprovalFields, WorkflowAssistantFields, WorkflowTriggerFields, triggerLabel } from "./WorkflowFields.tsx";
import { UnsavedChangesDialog } from "../shell/UnsavedChangesDialog.tsx";
import { triggerText } from "./WorkflowDefinitionRow.tsx";
import { kindIcons, WorkflowMap } from "./WorkflowMap.tsx";
import { WorkflowPluginFields } from "./WorkflowPluginFields.tsx";
import { LastStepResult } from "./WorkflowRuns.tsx";
import { InspectValue, WorkflowField } from "./WorkflowValueInput.tsx";
import { newStep, newTrigger, workflowIssueText, readWorkflowOperations, stepKindLabel, stepName, valueConnections, valueOptions, valueSource, type Step, type Trigger, type WorkflowOperation } from "./workflow-editor-model.ts";
import { WorkflowRefusal, changeWorkflow, readWorkflows } from "./workflow-requests.ts";

const stepKinds = ["plugin", "approval", "assistant"] as const;
const triggerKinds = ["folder", "interval", "daily"] as const;
const startCardKey = "$triggers";
const addStepKey = "$add-step";

type Inspection = { token: string; source: number; target: number } | { index: number };

export function WorkflowEditor({ client, id, name, active, autoStartEnabled, hasLiveRun, lastRun, openOutput, runDisabled, close, changed }: {
  client: HostClient; id?: string; name?: string; active: boolean; autoStartEnabled: boolean; hasLiveRun: boolean;
  lastRun?: WorkflowRun; openOutput(path: string): void;
  runDisabled: boolean;
  close(): void; changed(result?: { run?: string; removed?: boolean; automaticStartDisabledFor?: string }): void;
}) {
  const { t } = useTranslation();
  const [definition, setDefinition] = useState<WorkflowDefinition | undefined>(() => id ? undefined
    : { id: "flow-" + newBrowserUuid(), name: "", steps: [] });
  const initial = useRef(definition);
  const [discarding, setDiscarding] = useState(false);
  const backButton = useRef<HTMLElement | null>(null);
  const [triggers, setTriggerKeys] = useState<string[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [operations, setOperations] = useState<WorkflowOperation[]>([]);
  const [operationsUnavailable, setOperationsUnavailable] = useState(false);
  const [pending, setPending] = useState<"save" | "remove">();
  const [issues, setIssues] = useState(new Map<string, string>());
  const [general, setGeneral] = useState<WorkflowIssue[]>([]);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [openCards, setOpenCards] = useState(new Set([startCardKey]));
  const [cardFocus, setCardFocus] = useState<{ key: string; scroll?: boolean }>();
  const [focusError, setFocusError] = useState(false);
  const [hoverInspection, setHoverInspection] = useState<Inspection>();
  const [focusInspection, setFocusInspection] = useState<Inspection>();
  const editor = useRef<HTMLFormElement>(null);
  const firstControl = useRef<HTMLInputElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const form = useId();
  const loaded = !!definition;
  useEffect(() => {
    if (!id || loaded) return;
    const abort = new AbortController();
    void readWorkflows(client, { action: "show", id }, abort.signal).then(({ workflow }) => {
      if (abort.signal.aborted) return;
      initial.current = workflow;
      setDefinition(workflow);
      setTriggerKeys((workflow.triggers ?? []).map(() => newBrowserUuid()));
    }).catch(() => { if (!abort.signal.aborted) setLoadError(true); });
    return () => abort.abort();
  }, [id, client, loaded]);

  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    void readWorkflowOperations(client, abort.signal).then(operations => {
      if (!abort.signal.aborted) { setOperations(operations); setOperationsUnavailable(false); }
    }).catch(() => { if (!abort.signal.aborted) setOperationsUnavailable(true); });
    return () => abort.abort();
  }, [active, client]);
  useLayoutEffect(() => { if (loaded) firstControl.current?.focus(); }, [loaded]);
  useLayoutEffect(() => {
    if (!cardFocus) return;
    const control = editor.current?.querySelector<HTMLElement>(`[data-workflow-card="${CSS.escape(cardFocus.key)}"]`);
    if (cardFocus.scroll) control?.scrollIntoView({ block: "center", inline: "nearest" });
    control?.focus({ preventScroll: cardFocus.scroll });
    setCardFocus(undefined);
  }, [cardFocus]);

  useLayoutEffect(() => {
    if (focusError && !pending) {
      const field = editor.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      (field?.querySelector<HTMLElement>("input") ?? field)?.focus();
      setFocusError(false);
    }
  }, [focusError, pending]);

  function change(next: WorkflowDefinition, path?: string) {
    setDefinition(next);
    if (!path) { setIssues(new Map()); setGeneral([]); }
    else setIssues(previous => new Map([...previous].filter(([key]) => !within(key, path))));
  }
  function expand(key: string) { setOpenCards(previous => new Set([...previous, key])); }
  const issue = (path: string) => issues.get(path);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!definition || pending) return;
    const invalid = editor.current?.querySelector("[data-workflow-invalid]");
    if (invalid) {
      const card = invalid.closest<HTMLElement>("[data-card-key]")?.dataset.cardKey;
      if (card) expand(card);
      setFocusError(true);
      return;
    }
    const run = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "run";
    setPending("save");
    setIssues(new Map());
    setGeneral([]);
    try {
      await changeWorkflow(client, { action: "register", definition });
      changed({ run: run ? definition.id : undefined, automaticStartDisabledFor: autoStartEnabled ? definition.name.trim() : undefined });
    } catch (error) {
      const fields = Array.from(editor.current?.querySelectorAll<HTMLElement>("[data-workflow-field]") ?? []);
      const messages = new Map<string, string>();
      const unmatched: WorkflowIssue[] = [];
      const cards = new Set<string>();
      const failures = error instanceof WorkflowRefusal && error.issues.length ? error.issues.map(issue => ({ ...issue, message: workflowIssueText(issue) }))
        : [{ path: "$", message: messageText(error instanceof Error ? error : String(error)) }];
      for (const failure of failures) {
        const field = fields.filter(field => within(failure.path, field.dataset.workflowField!))
          .sort((a, b) => b.dataset.workflowField!.length - a.dataset.workflowField!.length)[0];
        const path = field?.dataset.workflowField;
        const card = field?.closest<HTMLElement>("[data-card-key]")?.dataset.cardKey;
        if (card) cards.add(card);
        if (path) messages.set(path, [messages.get(path), failure.message].filter(Boolean).join(" "));
        else unmatched.push(failure);
      }
      setIssues(messages);
      setGeneral(unmatched);
      setOpenCards(previous => new Set([...previous, ...cards]));
      setFocusError(true);
    } finally { setPending(undefined); }
  }

  async function remove() {
    if (!id || pending) return;
    setPending("remove");
    setRemoveError("");
    try {
      await changeWorkflow(client, { action: "remove", id });
      changed({ removed: true });
    } catch (error) { setRemoveError(messageText(error instanceof Error ? error : String(error))); }
    finally { setPending(undefined); }
  }

  const startTriggers = definition?.triggers ?? [];
  const startLabel = startTriggers.length ? startTriggers.map(trigger => {
    if (trigger.kind === "folder" && !trigger.folder || trigger.kind === "interval" && !Number.isFinite(trigger.minutes)
      || trigger.kind === "daily" && !trigger.time) return triggerLabel(trigger.kind);
    return triggerText(trigger);
  }).join(" · ") : t("Manual");
  const inspection = hoverInspection ?? focusInspection;
  const highlight = new Set<number>();
  if (definition && inspection) {
    if ("token" in inspection) {
      highlight.add(inspection.source);
      highlight.add(inspection.target);
    }
    for (const { source, target, token } of valueConnections(definition.steps)) {
      if ("token" in inspection ? inspection.token === token : inspection.index === source || inspection.index === target) {
        highlight.add(source);
        highlight.add(target);
      }
    }
  }
  const results = new Map(lastRun?.steps.map(step => [step.id, step]));
  const automaticStartNotice = loaded && autoStartEnabled ? form + "-automatic-start" : undefined;
  return <ScreenLayout details={name || t("New workflow")}
    back={{ label: t("Flows"), disabled: !!pending, onBack: () => {
      if (JSON.stringify(initial.current) === JSON.stringify(definition) && !editor.current?.querySelector("[data-workflow-invalid]")) return close();
      backButton.current = document.activeElement as HTMLElement;
      setDiscarding(true);
    } }}
    actions={<div className="workflow-actions">
      {id && loaded && <Button ref={removeButton} size="sm" variant="destructive" type="button" disabled={!!pending} onClick={() => {
        setRemoveError(""); setRemoving(true);
      }}>{t("Remove workflow")}</Button>}
      <Button size="sm" type="submit" form={form} disabled={!loaded || !!pending}
        aria-describedby={automaticStartNotice}>{t("Save workflow")}</Button>
      <Button size="sm" variant="outline" type="submit" value="run" form={form} disabled={!loaded || !!pending || runDisabled}
        aria-describedby={automaticStartNotice}>{t("Save and run")}</Button>
    </div>}>
    {!definition ? <InPlaceStatus tone={loadError ? "error" : undefined}>{t(loadError ? "Workflow information is unavailable." : "Loading…")}</InPlaceStatus>
      : <form ref={editor} id={form} className="workflow-editor" noValidate onSubmit={event => void save(event)}>
        {automaticStartNotice && <Status tone="warning" variant="plain"
          label={<span id={automaticStartNotice}>{t("Saving turns off automatic start. Turn it back on in the flow list.")}</span>} />}
        {general.length > 0 && <InPlaceStatus tone="error">
          <ul className="workflow-issues">{general.map(({ message }, index) => <li key={index}>{message}</li>)}</ul>
        </InPlaceStatus>}
        <fieldset className="workflow-editor-fields" disabled={!!pending}>
          <WorkflowMap start={startLabel} highlight={highlight}
            steps={definition.steps.map(step => ({ id: step.id, kind: step.kind, label: stepName(step, operations) }))}
            openCard={id => {
              const key = id ?? startCardKey;
              expand(key);
              setCardFocus({ key, scroll: true });
            }}
            onInspect={(source, index) => inspect(source, index === undefined ? undefined : { index })} />
          <WorkflowField label={t("Name")} path="name" error={issue("name")}>
            {control => <Input {...control} ref={firstControl} value={definition.name} onChange={event => change({ ...definition, name: event.target.value }, "name")} />}
          </WorkflowField>
          <Card cardKey={startCardKey} title={t("Start condition")} summary={startLabel} open={openCards.has(startCardKey)} toggle={toggle}
            hasIssue={hasIssue("triggers")}>
            {startTriggers.map((trigger, index) => {
              const path = "triggers[" + index + "]";
              return <div className="workflow-trigger-fields" key={triggers[index]}>
                <div className="workflow-card-heading">
                  <h3>{triggerLabel(trigger.kind)}</h3>
                  <Button size="icon-sm" variant="ghost" type="button" title={t("Remove condition")} aria-label={t("Remove condition")} onClick={() => {
                    setTriggerKeys(triggers.filter((_, at) => at !== index));
                    change({ ...definition, triggers: startTriggers.filter((_, at) => at !== index) });
                    setCardFocus({ key: startCardKey });
                  }}><Trash2 /></Button>
                </div>
                <WorkflowTriggerFields client={client} trigger={trigger} path={path} issue={issue} onChange={next =>
                  change({ ...definition, triggers: startTriggers.map((item, at) => at === index ? next : item) }, path)} />
              </div>;
            })}
            {!startTriggers.length && <p className="text-muted-foreground">{t("Manual")}</p>}
            <AddMenu label={t("Add condition")} items={triggerKinds.map(kind => ({ kind, label: triggerLabel(kind) }))}
              onAdd={kind => {
                setTriggerKeys([...triggers, newBrowserUuid()]);
                change({ ...definition, triggers: [...startTriggers, newTrigger(kind)] }, "triggers");
              }} />
          </Card>
          {definition.steps.map((step, index) => {
            const path = "steps[" + index + "]";
            const options = valueOptions(definition, operations, index);
            const changeStep = (next: Step) => change({ ...definition, steps: definition.steps.map((item, at) => at === index ? next : item) }, path);
            const result = results.get(step.id);
            return <Fragment key={step.id}>
              {addStep(index)}
              <Card kind={step.kind} cardKey={step.id} title={(index + 1) + ". " + stepName(step, operations)}
                summary={step.kind === "approval" && step.title ? t("Approval step") : undefined}
                open={openCards.has(step.id)} toggle={toggle} hasIssue={hasIssue(path)}
                footer={result && <LastStepResult key={lastRun?.id} step={result} openOutput={openOutput} />}
                actions={<div className="workflow-actions">
                  <Button size="icon-sm" variant="ghost" type="button" title={t("Move step up")} aria-label={t("Move step up")}
                    disabled={index === 0} onClick={() => moveStep(index, -1)}><ArrowUp /></Button>
                  <Button size="icon-sm" variant="ghost" type="button" title={t("Move step down")} aria-label={t("Move step down")}
                    disabled={index === definition.steps.length - 1} onClick={() => moveStep(index, 1)}><ArrowDown /></Button>
                  <Button size="icon-sm" variant="ghost" type="button" title={t("Remove step")} aria-label={t("Remove step")}
                    onClick={() => {
                      change({ ...definition, steps: definition.steps.filter((_, at) => at !== index) });
                      setCardFocus({ key: definition.steps[index + 1]?.id ?? definition.steps[index - 1]?.id ?? addStepKey });
                    }}><Trash2 /></Button>
                </div>}>
                <InspectValue.Provider value={{
                  source: token => valueSource(token, definition.steps, index),
                  inspect: (mode, value) => inspect(mode, value && { ...value, target: index + 1 }),
                }}>
                  {step.kind === "plugin" ? <WorkflowPluginFields step={step} path={path} options={options} operations={operations}
                    issue={issue} onChange={changeStep} unavailable={operationsUnavailable} />
                    : step.kind === "approval" ? <WorkflowApprovalFields step={step} path={path} issue={issue} options={options} onChange={changeStep} />
                      : <WorkflowAssistantFields client={client} step={step} path={path} issue={issue} options={options} onChange={changeStep} />}
                </InspectValue.Provider>
              </Card>
            </Fragment>;
          })}
          {addStep(definition.steps.length, addStepKey)}
        </fieldset>
      </form>}
    {discarding && <UnsavedChangesDialog open pending={false} tabName={definition?.name.trim() || name || t("New workflow")}
      hasDrafts={false} finalFocus={() => backButton.current} onCancel={() => setDiscarding(false)} onDiscard={close} />}
    {removing && <DangerConfirmation title={t("Remove “{{name}}”?", { name: name ?? definition?.name ?? "" })}
      description={t("Run history is kept.") + (hasLiveRun ? " " + t("Active runs continue with the definition they started with.") : "")}
      action={t("Remove workflow")} pending={pending === "remove"} error={removeError} returnFocus={removeButton}
      onConfirm={() => void remove()} onClose={() => setRemoving(false)} />}
  </ScreenLayout>;

  function hasIssue(path: string) { return [...issues.keys()].some(key => within(key, path)); }

  function inspect(source: "pointer" | "focus", current?: Inspection) {
    if (source === "pointer") setHoverInspection(current);
    else setFocusInspection(current);
  }

  function toggle(key: string) {
    setOpenCards(previous => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  function addStep(index: number, key?: string) {
    return <AddMenu compact label={t("Add step")} cardKey={key} items={stepKinds.map(kind => ({ kind, label: stepKindLabel(kind) }))} onAdd={kind => {
      if (!definition) return;
      const step = newStep(kind);
      const steps = definition.steps.slice();
      steps.splice(index, 0, step);
      change({ ...definition, steps });
      expand(step.id);
      setCardFocus({ key: step.id });
    }} />;
  }

  function moveStep(index: number, offset: number) {
    if (!definition) return;
    const steps = definition.steps.slice();
    const [step] = steps.splice(index, 1);
    steps.splice(index + offset, 0, step!);
    change({ ...definition, steps });
    setCardFocus({ key: step!.id });
  }
}

function within(path: string, field: string) {
  return path === field || path.startsWith(field + ".") || path.startsWith(field + "[");
}

function Card({ kind = "start", cardKey, title, summary, open, hasIssue, toggle, actions, footer, children }: {
  kind?: keyof typeof kindIcons; cardKey: string; title: string; summary?: string; open: boolean; hasIssue: boolean;
  toggle(key: string): void; actions?: ReactNode; footer?: ReactNode; children: ReactNode;
}) {
  const id = useId();
  const { t } = useTranslation();
  const Icon = kindIcons[kind];
  return <section className="workflow-card" aria-labelledby={id + "-title"} data-card-key={cardKey} data-invalid={hasIssue || undefined}>
    <div className="workflow-card-heading">
      <Button id={id + "-title"} data-workflow-card={cardKey} variant="ghost" type="button" className="workflow-card-toggle"
        aria-expanded={open} aria-controls={id} onClick={() => toggle(cardKey)}>
        {open ? <ChevronDown /> : <ChevronRight />}
        <Icon aria-hidden="true" />
        <span className="workflow-clip" title={title}>{title}</span>
        {!open && summary && <span className="workflow-clip text-muted-foreground" title={summary}>{summary}</span>}
        {!open && hasIssue && <span className="sr-only">{t("Check the highlighted fields.")}</span>}
      </Button>
      {actions}
    </div>
    <div id={id} className="workflow-card-fields" hidden={!open}>{children}</div>
    {footer}
  </section>;
}

function AddMenu<Kind extends string>({ label, items, onAdd, cardKey, compact }: {
  compact?: boolean; label: string; items: { kind: Kind; label: string }[]; onAdd(kind: Kind): void; cardKey?: string;
}) {
  return <div className="workflow-add">
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button data-workflow-card={cardKey} type="button" size={compact ? "icon-sm" : "sm"} variant="outline" aria-label={label} title={label} />}><Plus />{!compact && label}</DropdownMenuTrigger>
      <DropdownMenuContent>{items.map(item => <DropdownMenuItem key={item.kind} onClick={() => onAdd(item.kind)}>{item.label}</DropdownMenuItem>)}</DropdownMenuContent>
    </DropdownMenu>
  </div>;
}
