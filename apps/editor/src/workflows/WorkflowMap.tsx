import { useId, useState, type ReactNode } from "react";
import { ArrowRight, Bot, ChevronDown, ChevronRight, Hand, Play, Plug } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { stepKindLabel, valueChipColors, type Step } from "./workflow-editor-model.ts";

export const kindIcons = { start: Play, plugin: Plug, approval: Hand, assistant: Bot };

type MapStep = { id: string; kind: Step["kind"]; label: string; status?: ReactNode };

export function WorkflowMap({ start, steps, currentStep, openStep, openCard, highlight, onInspect }: {
  start: string; steps: MapStep[];
  currentStep?: string;
  openStep?: (id: string) => void;
  openCard?: (id?: string) => void;
  highlight?: Set<number>;
  onInspect?: (source: "pointer" | "focus", index?: number) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return <section className="workflow-map" aria-label={t("Flow map")}>
    <div className={`workflow-map-title ${openStep ? "type-group-title" : "type-section-title"}`} aria-hidden="true">{t("Flow map")}</div>
    <Button className={openStep ? "workflow-map-toggle type-group-title" : "workflow-map-toggle"} type="button" size="sm" variant="ghost"
      aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
      {expanded ? <ChevronDown /> : <ChevronRight />}
      {t("Flow map · {{count}} steps", { count: steps.length })}
    </Button>
    <ol id={id} className="workflow-map-nodes" data-expanded={expanded || undefined}>
      {node(undefined, 0, openCard ? start : t("Start condition"), Play, t("Start condition"))}
      {steps.map((step, index) => node(step.id, index + 1, (index + 1) + ". " + step.label,
        kindIcons[step.kind], stepKindLabel(step.kind), step.status))}
    </ol>
  </section>;

  function node(key: string | undefined, index: number, label: string, Icon: typeof Play, description: string, status?: ReactNode) {
    const title = <><Icon aria-hidden="true" /><span className="workflow-clip">{label}</span></>;
    const color = valueChipColors[index % valueChipColors.length];
    return <li key={key ?? 0} className="workflow-map-node">
      <div className="workflow-map-item" aria-current={key && key === currentStep ? "step" : undefined} data-color={color} data-highlighted={highlight?.has(index) || undefined}
        onPointerEnter={() => onInspect?.("pointer", index)} onPointerLeave={() => onInspect?.("pointer")}>
        {openCard || (key && openStep)
          ? <Button type="button" variant="ghost" size="sm" className="workflow-map-label" title={index === 0 ? start : label}
            aria-description={description} onClick={() => openCard ? openCard(key) : key && openStep?.(key)}
            onFocus={() => onInspect?.("focus", index)} onBlur={() => onInspect?.("focus")}>{title}</Button>
          : <div className="workflow-map-label type-item-name" title={label} aria-description={description}>{title}</div>}
        {index === 0 && !openCard && <div className="workflow-map-status type-helper">{start}</div>}
        {status && <div className="workflow-map-status">{status}</div>}
      </div>
      {index < steps.length && <ArrowRight className="workflow-map-arrow" aria-hidden="true" />}
    </li>;
  }
}
