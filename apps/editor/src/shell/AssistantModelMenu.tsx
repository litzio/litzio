import { useId, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";

export type ModelMenuGroup = {
  label: string; value: string; options: { value: string; label: string; description?: string; icon?: ReactNode }[]; disabled: boolean;
  /** What a choice here changes, on hover and keyboard focus. */
  help: string;
  /** Why only this group is locked, shown in the menu. */
  locked?: string;
  /** A long list, which scrolls by itself; the others are segments. */
  list?: boolean;
  /** Ordered steps on one line of equal height, however many; holds the current value's name, also one the options lack. */
  scale?: string;
  onSelect(value: string): void;
};

/** Left and Right move within a line of segments or steps; Up and Down walk the whole menu. */
function moveInSegments(event: KeyboardEvent<HTMLElement>) {
  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
  const index = items.findIndex(item => item === item.ownerDocument.activeElement);
  if (index < 0) return;
  event.preventDefault(); event.stopPropagation();
  items[(index + step + items.length) % items.length]!.focus();
}

/** The steps keep the menu's radio items and only look like a scale; the title line names the pointed or focused step. */
function Scale({ value, options, onPoint }: Pick<ModelMenuGroup, "value" | "options"> & { onPoint(label?: string): void }) {
  const current = options.findIndex(option => option.value === value);
  return <>
    <div className="assistant-scale" style={{ "--assistant-scale-fill": Math.max(0, current) / Math.max(1, options.length - 1) } as CSSProperties} onBlur={() => onPoint()}>
      {options.map((option, index) => <DropdownMenuRadioItem key={option.value} value={option.value} className="assistant-scale-step" data-reached={index <= current || undefined}
        aria-description={option.description} onFocus={() => onPoint(option.label)}>
        <span className="sr-only">{option.label}</span>
      </DropdownMenuRadioItem>)}
    </div>
    <div className="assistant-scale-ends type-helper" aria-hidden="true"><span>{i18n.t("Faster")}</span><span>{i18n.t("Deeper")}</span></div>
  </>;
}

function Group({ label, value, options, disabled, help, locked, list, scale, onSelect }: ModelMenuGroup) {
  const [pointed, setPointed] = useState<string>();
  const id = useId();
  const described = options.filter(option => option.description);
  return <Tooltip disabled={!!locked}>
    <TooltipTrigger render={<DropdownMenuRadioGroup className="assistant-model-group" data-list={list ? options.length > 3 ? "long" : "short" : undefined} value={value} disabled={disabled} onValueChange={onSelect}
      aria-labelledby={id} aria-describedby={locked ? `${id}-locked` : undefined} onKeyDown={list ? undefined : moveInSegments} />}>
      {scale === undefined ? <div id={id} className="type-group-title">{label}</div>
        : <div className="assistant-scale-title type-group-title"><span id={id}>{label}</span><span className="assistant-scale-value" aria-hidden="true">{pointed ?? scale}</span></div>}
      {locked ? <p id={`${id}-locked`} className="type-helper">{locked}</p> : null}
      {scale !== undefined ? <Scale value={value} options={options} onPoint={setPointed} /> : <div className={list ? "assistant-model-list" : "view-toggle"}>
        {options.map(option => list ? <DropdownMenuRadioItem key={option.value} value={option.value}>
          <span>{option.label}</span><Check aria-hidden="true" style={{ visibility: option.value === value ? "visible" : "hidden" }} />
        </DropdownMenuRadioItem> : <DropdownMenuRadioItem key={option.value} value={option.value} className="view-toggle-option min-h-0 py-0" data-segment-label={option.label} aria-description={option.description}>
          {option.icon}<span className="view-toggle-label">{option.label}</span>
        </DropdownMenuRadioItem>)}
      </div>}
    </TooltipTrigger>
    <TooltipContent side="left" className="assistant-choice-help pointer-events-none"><div className="grid gap-1">
      <p>{label}: {help}</p>
      {described.map(option => <p key={option.value}>{option.label}: {option.description}</p>)}
    </div></TooltipContent>
  </Tooltip>;
}

/** One button for what answers: the provider, its model, the reasoning effort and the session mode. */
export function AssistantModelMenu({ triggerRef, icon, name, detail, summary, groups, busy, reason, visible, open, onOpenChange }: {
  triggerRef?: Ref<HTMLButtonElement>; icon?: ReactNode; name: string; detail?: string;
  /** The current choices in full; the button may shorten them. */
  summary: string;
  groups: ModelMenuGroup[];
  /** Work in progress locks every choice and closes the menu. */
  busy: boolean;
  /** Why nothing can be chosen, while every group is locked. */
  reason: string;
  visible: boolean; open: boolean; onOpenChange(open: boolean): void;
}) {
  // Groups also lock for a moment while a choice is applied, such as another provider's list: an open menu stays.
  const locked = busy || !open && groups.every(group => group.disabled);
  const label = i18n.t("{{name}} settings", { name: i18n.t("Model") });
  return <DropdownMenu open={open && visible && !locked} onOpenChange={onOpenChange}>
    {/* A locked button keeps its reason readable: the wrapper becomes the named keyboard stop. */}
    <Tooltip disabled={open && !locked}><TooltipTrigger render={locked ? <span className="assistant-model" tabIndex={0} aria-label={label} /> : <span className="assistant-model" />}>
      <DropdownMenuTrigger disabled={locked} render={<Button ref={triggerRef} type="button" variant="ghost" size="sm" aria-label={label} aria-description={summary} />}>
        {icon}<span className="assistant-model-name">{name}</span>{detail ? <span className="assistant-model-detail">{detail}</span> : null}<ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
    </TooltipTrigger><TooltipContent className="assistant-choice-help pointer-events-none"><div className="grid gap-1"><p className="break-words">{summary}</p>{locked ? <p>{reason}</p> : null}</div></TooltipContent></Tooltip>
    {/* The menu grows upward from its button: once something is chosen it does not shrink, so the choices stay under the pointer while others load. */}
    <DropdownMenuContent side="top" align="start" className="assistant-choices assistant-model-menu"
      onClickCapture={event => { event.currentTarget.style.minHeight = `${event.currentTarget.offsetHeight}px`; }}>
      {groups.map(group => <Group key={group.label} {...group} />)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
