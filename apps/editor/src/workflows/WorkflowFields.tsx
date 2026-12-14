import { useCallback, useId, useRef, useState } from "react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { SelectControl } from "../components/ui/settings.tsx";
import type { WorkflowAssistantStep, WorkflowApprovalStep } from "../../shared/workflows.ts";
import { WORKFLOW_WEEKDAYS } from "../../shared/workflows.ts";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { FolderDialog } from "../shell/FolderDialog.tsx";
import { browseHostFolder, folderPlaces, requestFolder } from "../shell/folder-requests.ts";
import { FieldError } from "../ui/primitives.tsx";
import { WorkflowField, WorkflowValueInput } from "./WorkflowValueInput.tsx";
import type { Trigger, ValueOption } from "./workflow-editor-model.ts";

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
  const browse = useCallback((folder: string) => browseHostFolder(folder, undefined, client), [client]);
  const places = useCallback(() => folderPlaces(client), [client]);
  const formatter = new Intl.DateTimeFormat(i18n.language, { weekday: "short", timeZone: "UTC" });

  if (trigger.kind === "folder") return <>
    <WorkflowField label={i18n.t("Folder source")} path={path + ".folder"} error={issue(path + ".folder")}>
      {control => <div className="workflow-value-row">
        <Input {...control} value={trigger.folder} title={trigger.folder}
          onChange={event => onChange({ ...trigger, folder: event.target.value })} />
        <Button ref={choose} type="button" size="sm" variant="outline" onClick={() => setPicking(true)}>{i18n.t("Choose folder")}</Button>
      </div>}
    </WorkflowField>
    <FolderDialog open={picking} title={i18n.t("Choose folder")} selectOnly initialPath={trigger.folder}
      recent={[]} browse={browse} places={places} returnFocus={choose} onClose={() => setPicking(false)}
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
      {WORKFLOW_WEEKDAYS.map((day, index) => <label key={day}>
        <input type="checkbox" checked={days.includes(day)} onChange={event => {
          const next = event.target.checked ? [...days, day] : days.filter(item => item !== day);
          onChange({ ...trigger, days: next.length === WORKFLOW_WEEKDAYS.length ? undefined : next });
        }} />
        {formatter.format(Date.UTC(2024, 0, 7 + index))}
      </label>)}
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
  const browse = useCallback(async (path: string) => {
    const location = await browseHostFolder(path, undefined, client);
    if (picking === "folders") return location;
    const { entries } = await requestFolder(location.path, undefined, false, client);
    return { ...location, entries };
  }, [client, picking]);
  const places = useCallback(() => folderPlaces(client), [client]);
  function picker(field: NonNullable<typeof picking>) {
    return <Button type="button" size="sm" variant="outline" onClick={event => {
      opener.current = event.currentTarget;
      setPicking(field);
    }}>{i18n.t(field === "folders" ? "Choose folder" : "Choose file")}</Button>;
  }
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
        { value: "opened-folders", label: i18n.t("Opened folders") },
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
    {picking && <FolderDialog open selectOnly choose={picking === "folders" ? "folder" : "file"}
      title={i18n.t(picking === "folders" ? "Choose folder" : "Choose file")} initialPath={step.folders?.[0] ?? ""}
      recent={[]} browse={browse} places={places} returnFocus={opener} onClose={() => setPicking(undefined)}
      onOpen={async selected => {
        if (picking === "output") onChange({ ...step, output: selected });
        else {
          const next = [...(step[picking] ?? []), selected];
          (picking === "folders" ? setFolders : setReferences)(next.join("\n"));
          onChange({ ...step, [picking]: next });
        }
        setPicking(undefined);
        return "";
      }} />}
  </>;
}

function lines(value: string) {
  return value.split("\n").map(line => line.trim()).filter(Boolean);
}
