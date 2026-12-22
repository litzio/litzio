import { useId, useRef, useState } from "react";
import { Button } from "../components/ui/button.tsx";
import { Checkbox, Input } from "../components/ui/input.tsx";
import { SelectControl } from "../components/ui/settings.tsx";
import type { WorkflowAssistantStep, WorkflowApprovalStep } from "../../shared/workflows.ts";
import { WORKFLOW_WEEKDAYS } from "../../shared/workflows.ts";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { childPath } from "../shell/document-path.ts";
import { FolderDialog } from "../shell/FolderDialog.tsx";
import { NewDialog } from "../shell/NewDialog.tsx";
import { FieldError } from "../ui/primitives.tsx";
import { WorkflowField, WorkflowValueInput } from "./WorkflowValueInput.tsx";
import { outputStart, type Trigger, type ValueOption } from "./workflow-editor-model.ts";

export const triggerLabel = (kind: Trigger["kind"]) => ({
  folder: i18n.t("Folder arrival"), interval: i18n.t("Interval"), daily: i18n.t("Daily schedule"),
})[kind];

type IssueAt = (path: string) => string | undefined;

export function WorkflowTriggerFields({ client, trigger, path, issue, onChange }: {
  client: HostClient; trigger: Trigger; path: string; issue: IssueAt; onChange(trigger: Trigger): void;
}) {
  const [picking, setPicking] = useState(false);
  const [extensions, setExtensions] = useState<string>();
  const daysErrorId = useId();
  const choose = useRef<HTMLButtonElement>(null);
  const formatter = new Intl.DateTimeFormat(i18n.language, { weekday: "short", timeZone: "UTC" });

  if (trigger.kind === "folder") return <>
    <WorkflowField label={i18n.t("Folder source")} path={path + ".folder"} error={issue(path + ".folder")}>
      {control => <div className="workflow-value-row">
        <Input {...control} value={trigger.folder} title={trigger.folder}
          onChange={event => onChange({ ...trigger, folder: event.target.value })} />
        <Button ref={choose} type="button" size="sm" variant="outline" onClick={() => setPicking(true)}>{i18n.t("Choose folder")}</Button>
      </div>}
    </WorkflowField>
    <FolderDialog open={picking} client={client} title={i18n.t("Choose folder")} selectOnly initialPath={trigger.folder}
      recent={[]} returnFocus={choose} onClose={() => setPicking(false)}
      onOpen={async folder => { onChange({ ...trigger, folder }); setPicking(false); return ""; }} />
    <WorkflowField label={i18n.t("Extensions")} path={path + ".extensions"} error={issue(path + ".extensions")}>
      {control => <Input {...control} value={extensions ?? trigger.extensions.join(", ")}
        onChange={event => {
          const value = event.target.value;
          setExtensions(value);
          onChange({ ...trigger, extensions: value.split(/[,\s]+/).filter(Boolean) });
        }} />}
    </WorkflowField>
  </>;
  if (trigger.kind === "interval") return <WorkflowField label={i18n.t("Minutes between runs")} path={path + ".minutes"} error={issue(path + ".minutes")}>
    {control => <Input {...control} type="number" value={Number.isNaN(trigger.minutes) ? "" : trigger.minutes}
      onChange={event => onChange({ ...trigger, minutes: event.target.valueAsNumber })} />}
  </WorkflowField>;
  const days = trigger.days ?? WORKFLOW_WEEKDAYS;
  const daysError = issue(path + ".days");
  return <>
    <WorkflowField label={i18n.t("Time")} path={path + ".time"} error={issue(path + ".time")}>
      {control => <Input {...control} type="time" value={trigger.time} onChange={event => onChange({ ...trigger, time: event.target.value })} />}
    </WorkflowField>
    <fieldset className="workflow-days" data-workflow-field={path + ".days"} aria-invalid={!!daysError || undefined}
      aria-describedby={daysError ? daysErrorId : undefined}>
      <legend className="form-label">{i18n.t("Days")}</legend>
      {WORKFLOW_WEEKDAYS.map((day, index) => <Checkbox key={day} label={formatter.format(Date.UTC(2024, 0, 7 + index))}
        checked={days.includes(day)} onCheckedChange={checked => {
          const next = checked ? [...days, day] : days.filter(item => item !== day);
          onChange({ ...trigger, days: next.length === WORKFLOW_WEEKDAYS.length ? undefined : next });
        }} />)}
      <FieldError inline id={daysErrorId}>{daysError}</FieldError>
    </fieldset>
  </>;
}

export function WorkflowApprovalFields({ step, path, issue, options, onChange }: {
  step: WorkflowApprovalStep; path: string; issue: IssueAt; options: ValueOption[];
  onChange(step: WorkflowApprovalStep): void;
}) {
  return <>
    <WorkflowField label={i18n.t("Approval title")} path={path + ".title"} error={issue(path + ".title")}>
      {control => <WorkflowValueInput control={control} value={step.title} options={options} onChange={title => onChange({ ...step, title })} />}
    </WorkflowField>
    <WorkflowField label={i18n.t("Approval message")} path={path + ".message"} error={issue(path + ".message")}>
      {control => <WorkflowValueInput control={control} value={step.message ?? ""} options={options} multiline onChange={message => onChange({ ...step, message })} />}
    </WorkflowField>
  </>;
}

export function WorkflowAssistantFields({ client, step, path, issue, options, onChange }: {
  client: HostClient; step: WorkflowAssistantStep; path: string; issue: IssueAt; options: ValueOption[];
  onChange(step: WorkflowAssistantStep): void;
}) {
  const [picking, setPicking] = useState<"folders" | "references" | "output">();
  const opener = useRef<HTMLButtonElement>(null);
  function picker(field: NonNullable<typeof picking>) {
    return <Button type="button" size="sm" variant="outline" onClick={event => {
      opener.current = event.currentTarget;
      setPicking(field);
    }}>{i18n.t(field === "folders" ? "Choose folder" : field === "output" ? "Choose…" : "Choose file")}</Button>;
  }
  const start = outputStart(step.output);
  const [folders, setFolders] = useState<string>();
  const [references, setReferences] = useState<string>();
  return <>
    <WorkflowField label={i18n.t("Instructions")} path={path + ".prompt"} error={issue(path + ".prompt")}>
      {control => <WorkflowValueInput control={control} value={step.prompt} options={options} multiline onChange={prompt => onChange({ ...step, prompt })} />}
    </WorkflowField>
    <WorkflowField label={i18n.t("Output path")} path={path + ".output"} error={issue(path + ".output")}>
      {control => <div className="workflow-value-row">
        <WorkflowValueInput control={control} value={step.output} options={options} onChange={output => onChange({ ...step, output })} />
        {picker("output")}
      </div>}
    </WorkflowField>
    <WorkflowField label={i18n.t("Permission mode")} path={path + ".permission"} error={issue(path + ".permission")}>
      {control => <SelectControl {...control} value={step.permission} options={[
        { value: "read-only", label: i18n.t("Read-only") },
        { value: "opened-folders", label: i18n.t("Specified folders only") },
        { value: "full-access", label: i18n.t("Full access") },
      ]} onValueChange={permission => onChange({ ...step, permission: permission as WorkflowAssistantStep["permission"] })} />}
    </WorkflowField>
    <WorkflowField label={i18n.t("Folders (one path per line)")} path={path + ".folders"} error={issue(path + ".folders")}>
      {control => <div className="workflow-value-row">
        <WorkflowValueInput control={control} value={folders ?? step.folders?.join("\n") ?? ""} options={[]} multiline onChange={value => {
          setFolders(value);
          onChange({ ...step, folders: lines(value) });
        }} />
        {picker("folders")}
      </div>}
    </WorkflowField>
    <WorkflowField label={i18n.t("References (one path per line)")} path={path + ".references"} error={issue(path + ".references")}>
      {control => <div className="workflow-value-row">
        <WorkflowValueInput control={control} value={references ?? step.references?.join("\n") ?? ""} options={options} multiline onChange={value => {
          setReferences(value);
          onChange({ ...step, references: lines(value) });
        }} />
        {picker("references")}
      </div>}
    </WorkflowField>
    {/* A run may write over an existing file, so its name is as good as a new one. */}
    {picking === "output" && <NewDialog open busy={false} favorites={[]} folders={{ client }}
      newFile={{ defaultName: start.name, title: i18n.t("Output path"), submitLabel: i18n.t("Select") }}
      directory={start.directory || step.folders?.[0] || ""} returnFocus={opener} onClose={() => setPicking(undefined)}
      onCreate={async (folder, name) => { onChange({ ...step, output: childPath(folder, name) }); return ""; }} />}
    {(picking === "folders" || picking === "references") && <FolderDialog open client={client} selectOnly choose={picking === "folders" ? "folder" : "file"}
      title={i18n.t(picking === "folders" ? "Choose folder" : "Choose file")} initialPath={step.folders?.[0] ?? ""}
      recent={[]} returnFocus={opener} onClose={() => setPicking(undefined)}
      onOpen={async selected => {
        const next = [...(step[picking] ?? []), selected];
        (picking === "folders" ? setFolders : setReferences)(next.join("\n"));
        onChange({ ...step, [picking]: next });
        setPicking(undefined);
        return "";
      }} />}
  </>;
}

function lines(value: string) {
  return value.split("\n").map(line => line.trim()).filter(Boolean);
}
