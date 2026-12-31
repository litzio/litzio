import { createContext, useContext, useId, useRef, useState, type ReactNode } from "react";
import { Braces } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { Input, Textarea } from "../components/ui/input.tsx";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { FieldError } from "../ui/primitives.tsx";
import { i18n } from "../i18n.ts";
import { valueChipColors, type ValueOption } from "./workflow-editor-model.ts";

type FieldControl = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };

export function useWorkflowError(id: string, error?: string) {
  const [focused, setFocused] = useState(false);
  return {
    events: { onFocus: () => setFocused(true), onBlur: () => setFocused(false) },
    message: !error ? null : focused
      ? <FieldError passive side="top" align="end" id={id}>{error}</FieldError>
      : <span className="sr-only" id={id}>{error}</span>,
  };
}

export function WorkflowField({ label, path, error, children }: {
  label: string; path: string; error?: string; children(control: FieldControl): ReactNode;
}) {
  const id = useId();
  const feedback = useWorkflowError(id + "-error", error);
  return <div {...feedback.events} className="workflow-input" data-workflow-field={path}>
    <label className="form-label" htmlFor={id}>{label}</label>
    {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": error ? id + "-error" : undefined })}
    {feedback.message}
  </div>;
}

type InspectedValue = { token: string; source: number };
export const InspectValue = createContext<{
  source(token: string): number | undefined;
  inspect(mode: "pointer" | "focus", value?: InspectedValue): void;
} | undefined>(undefined);

export function WorkflowValueInput({ control, value, onChange, options, multiline = false, disabled }: {
  control: FieldControl; value: string; onChange(value: string): void; options: ValueOption[];
  multiline?: boolean; disabled?: boolean;
}) {
  const native = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState<{ start: number; end: number }>();
  const [query, setQuery] = useState("");
  const inspectValue = useContext(InspectValue);
  const parts = value.split(/(\{\{[^{}]*\}\})/u);
  const hasToken = parts.length > 1;
  const available = options.filter(option => option.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const begin = (start: number, end: number) => { setQuery(""); setSelection({ start, end }); };
  const openAtCursor = () => {
    const start = native.current?.selectionStart ?? value.length;
    begin(start, native.current?.selectionEnd ?? start);
  };
  function insert(option: ValueOption) {
    const { start, end } = selection!;
    const token = option.token;
    onChange(value.slice(0, start) + token + value.slice(end));
    setSelection(undefined);
    requestAnimationFrame(() => {
      native.current?.focus();
      native.current?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  const common = {
    ...control, disabled, value,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const next = event.currentTarget.value;
      onChange(next);
      const caret = event.currentTarget.selectionStart;
      if (!(event.nativeEvent as InputEvent).isComposing && next.length >= value.length && caret !== null
        && next[caret - 1] === "{" && options.length > 0) begin(caret - 1, caret);
    },
    ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => { native.current = element; },
  };

  return <div className="workflow-value-row">
    <div className="workflow-value-control" data-chips={hasToken && !focused || undefined}>
      {multiline ? <Textarea rows={2} {...common} /> : <Input {...common} />}
      {hasToken && <div className="workflow-value-preview ui-textarea-preview">
        {parts.map((part, index) => {
          if (index % 2 === 0) return <span key={index} aria-hidden="true">{part}</span>;
          const option = options.find(item => item.token === part);
          const source = option?.source ?? inspectValue?.source(part);
          const inspection = source === undefined ? undefined : { token: part, source };
          const inspectable = !!inspection && !!inspectValue;
          return <span key={index} className="workflow-chip" title={part}
            aria-hidden={inspectable ? undefined : true} tabIndex={inspectable ? 0 : undefined}
            data-color={source === undefined ? undefined : valueChipColors[source % valueChipColors.length]}
            onPointerEnter={inspectable ? () => inspectValue.inspect("pointer", inspection) : undefined}
            onPointerLeave={inspectable ? () => inspectValue.inspect("pointer") : undefined}
            onFocus={inspectable ? () => inspectValue.inspect("focus", inspection) : undefined}
            onBlur={inspectable ? () => inspectValue.inspect("focus") : undefined}>{option?.label ?? part}</span>;
        })}
      </div>}
    </div>
    {!!options.length && <Popover open={!!selection} onOpenChange={open => { if (!open) setSelection(undefined); }}>
      <Button ref={button} type="button" size="icon-sm" variant="ghost" aria-label={i18n.t("Insert value")} title={i18n.t("Insert value ({)")} disabled={disabled}
        aria-haspopup="dialog" aria-expanded={!!selection} onMouseDown={event => event.preventDefault()} onClick={openAtCursor}><Braces /></Button>
      <PopoverContent anchor={button} align="end" aria-label={i18n.t("Insert value")}
        finalFocus={() => native.current ?? true}>
        <Input compact value={query} aria-label={i18n.t("Search values")}
          placeholder={i18n.t("Search values")} onChange={event => setQuery(event.target.value)} />
        {available.length ? available.map(option => <Button key={option.token} type="button" size="sm" variant="ghost"
          className="workflow-option" title={option.token} onClick={() => insert(option)}>{option.label}</Button>)
          : <p>{i18n.t("No matching values")}</p>}
      </PopoverContent>
    </Popover>}
  </div>;
}
