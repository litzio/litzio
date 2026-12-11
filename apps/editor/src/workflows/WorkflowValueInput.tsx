import { useId, useRef, useState, type ReactNode } from "react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { FieldError } from "../ui/primitives.tsx";
import { i18n } from "../i18n.ts";
import type { ValueOption } from "./workflow-editor-model.ts";

type FieldControl = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };

export function WorkflowField({ label, path, error, children }: {
  label: string; path: string; error?: string; children(control: FieldControl): ReactNode;
}) {
  const id = useId();
  return <div className="workflow-input" data-workflow-field={path}>
    <label className="form-label" htmlFor={id}>{label}</label>
    {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": error ? id + "-error" : undefined })}
    <FieldError inline id={id + "-error"}>{error}</FieldError>
  </div>;
}

const chipColors = ["blue", "violet", "plum", "teal", "green", "graphite"];

export function WorkflowValueInput({ control, value, onChange, options, multiline = false, disabled }: {
  control: FieldControl; value: string; onChange(value: string): void; options: ValueOption[];
  multiline?: boolean; disabled?: boolean;
}) {
  const native = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState<{ start: number; end: number }>();
  const [query, setQuery] = useState("");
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
      {multiline ? <textarea {...common} rows={2} className="workflow-textarea" /> : <Input {...common} />}
      {hasToken && !focused && <div className="workflow-value-preview" aria-hidden="true">
        {parts.map((part, index) => {
          if (index % 2 === 0) return part;
          const option = options.find(item => item.token === part);
          return <span key={index} className="workflow-chip" title={part}
            data-color={option && chipColors[option.source % chipColors.length]}>{option?.label ?? part}</span>;
        })}
      </div>}
    </div>
    {!!options.length && <Popover open={!!selection} onOpenChange={open => { if (!open) setSelection(undefined); }}>
      <Button ref={button} type="button" size="sm" variant="outline" disabled={disabled}
        aria-haspopup="dialog" aria-expanded={!!selection} onMouseDown={event => event.preventDefault()} onClick={openAtCursor}>{i18n.t("Insert value")}</Button>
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
