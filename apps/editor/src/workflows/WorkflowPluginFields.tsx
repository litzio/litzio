import { useRef, useState } from "react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { SelectControl } from "../components/ui/settings.tsx";
import { i18n } from "../i18n.ts";
import type { WorkflowPluginStep } from "../../shared/workflows.ts";
import { WorkflowField, WorkflowValueInput } from "./WorkflowValueInput.tsx";
import type { Schema, ValueOption, WorkflowOperation } from "./workflow-editor-model.ts";

type IssueAt = (path: string) => string | undefined;

export function WorkflowPluginFields({ step, path, operations, options, issue, onChange, unavailable }: {
  step: WorkflowPluginStep; path: string; operations: WorkflowOperation[]; options: ValueOption[];
  issue: IssueAt; onChange(step: WorkflowPluginStep): void; unavailable: boolean;
}) {
  const operation = operations.find(item => item.id === step.operation);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState("");
  const picker = useRef<HTMLButtonElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const filtered = operations.filter(item => (item.title + " " + (item.description ?? "")).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const input = step.input ?? {};
  const inputPath = path + ".input";
  const fields = Object.entries(operation?.inputSchema.properties ?? {});
  const closedEmptyObject = operation?.inputSchema.additionalProperties === false && fields.length === 0;
  return <>
    <WorkflowField label={i18n.t("Operation")} path={path + ".operation"} error={issue(path + ".operation")}>
      {control => <Popover open={picking} onOpenChange={setPicking}>
        <Button {...control} aria-label={i18n.t("Choose plugin operation")} ref={picker} type="button" variant="outline" className="workflow-operation-picker"
          aria-haspopup="dialog" aria-expanded={picking} onClick={() => { setSearch(""); setPicking(true); }}>
          <span className="workflow-clip">{operation?.title || step.operation || i18n.t("Choose plugin operation")}</span>
        </Button>
        <PopoverContent anchor={picker} align="start" aria-label={i18n.t("Choose plugin operation")} initialFocus={searchBox}
          finalFocus={picker}>
          <Input ref={searchBox} compact value={search} aria-label={i18n.t("Search operations")}
            placeholder={i18n.t("Search operations")} onChange={event => setSearch(event.target.value)} />
          {filtered.length ? filtered.map(item => <Button key={item.id} type="button" size="sm" variant="ghost"
            className="workflow-option" onClick={() => {
              if (item.id !== step.operation) {
                const { input: _, ...previous } = step;
                onChange({ ...previous, operation: item.id });
              }
              setPicking(false);
            }}>
            <span>{item.title}</span>
            {item.description && <span className="text-muted-foreground">{item.description}</span>}
          </Button>) : <p>{i18n.t(unavailable ? "Plugin operations are unavailable." : "No matching operations")}</p>}
        </PopoverContent>
      </Popover>}
    </WorkflowField>
    {step.operation && (fields.length ? fields.map(([key, schema]) =>
      <PluginInput key={step.operation + ":" + key} label={schema.title?.trim() || schema.description?.trim() || key} path={inputPath + "." + key} schema={schema}
        value={Object.hasOwn(input, key) ? input[key] : undefined} options={options} issue={issue}
        onChange={value => {
          const next = { ...input };
          if (value === undefined) delete next[key];
          else Object.defineProperty(next, key, { value, writable: true, enumerable: true, configurable: true });
          onChange({ ...step, input: next });
        }} />
    ) : (!closedEmptyObject || Object.keys(input).length > 0) && <PluginInput key={step.operation} label={i18n.t("Input (JSON)")} path={inputPath}
      schema={{ type: "object" }} value={input} options={options} issue={issue}
      onChange={input => onChange({ ...step, input: input as WorkflowPluginStep["input"] })} wholeInput />)}
  </>;
}

function PluginInput({ label, value, schema, path, issue, options, onChange, wholeInput = false }: {
  label: string; value: unknown; schema: Schema; path: string; issue: IssueAt; options: ValueOption[];
  onChange(value: unknown): void; wholeInput?: boolean;
}) {
  const choices = schema.enum ?? (schema.type === "boolean" ? [true, false] : undefined);
  const choice = choices?.findIndex(item => JSON.stringify(item) === JSON.stringify(value)) ?? -1;
  const numeric = !choices && (schema.type === "number" || schema.type === "integer");
  const json = !choices && !numeric && schema.type !== "string";
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const [reference, setReference] = useState(!!choices && choice === -1 && value !== undefined);
  const text = draft ?? (value === undefined ? "" : typeof value === "string" && (!json || /^\{\{[^{}]*\}\}$/u.test(value))
    ? value : JSON.stringify(value, null, json ? 2 : undefined));
  const error = invalid ? i18n.t(json ? "Enter valid JSON." : "Enter a number or a value reference.") : issue(path);
  function update(next: string) {
    setDraft(next);
    try {
      if (next === "" && !wholeInput) onChange(schema.type === "string" && !choices ? "" : undefined);
      else if (!wholeInput && /^\{\{[^{}]*\}\}$/u.test(next)) onChange(next);
      else if (json) {
        const parsed: unknown = JSON.parse(next);
        if (wholeInput && (!parsed || typeof parsed !== "object" || Array.isArray(parsed))) throw new Error();
        onChange(parsed);
      } else if (numeric) {
        const number = Number(next);
        if (!next.trim() || !Number.isFinite(number) || (schema.type === "integer" && !Number.isInteger(number))) throw new Error();
        onChange(number);
      } else onChange(next);
      setInvalid(false);
    } catch { setInvalid(true); }
  }

  return <div data-workflow-invalid={invalid || undefined}>
    <WorkflowField label={label} path={path} error={error}>
      {control => choices && !reference ? <SelectControl {...control} value={choice < 0 ? "" : String(choice)}
        options={[
          { value: "", label: i18n.t("No value") },
          ...choices.map((item, index) => ({ value: String(index), label: typeof item === "boolean" ? i18n.t(item ? "True" : "False") : typeof item === "string" ? item : JSON.stringify(item) })),
          ...(options.length ? [{ value: "reference", label: i18n.t("Use a value reference") }] : []),
        ]} onValueChange={next => {
          if (next === "reference") { setReference(true); setDraft(""); onChange(undefined); }
          else onChange(next === "" ? undefined : choices[Number(next)]);
        }} /> : <WorkflowValueInput control={control} value={text} onChange={update} options={options} multiline={json} />}
    </WorkflowField>
    {reference && <Button size="sm" type="button" variant="ghost" onClick={() => {
      setReference(false);
      setDraft(undefined);
      onChange(undefined);
    }}>{i18n.t("Choose a fixed value")}</Button>}
  </div>;
}
