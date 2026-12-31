import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PanelsTopLeft, Trash2 } from "lucide-react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { InPlaceStatus, WithFieldError } from "../ui/primitives.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { DangerConfirmation } from "../components/ui/danger-confirmation.tsx";
import { problem } from "./useSeries.ts";
import {
  displayName, deletePreset, listPresets, matchingLayout, savePreset, QueryError,
  type Candidate, type Preset, type PresetList, type Source,
} from "./api.ts";

type Props = {
  source: Source;
  revision: string;
  disabled: boolean;
  layout: Preset;
  correct(message: string): void;
  apply(preset: Preset): Promise<void>;
};
type Choice = { kind: "delete" | "overwrite"; name: string } | { kind: "apply"; candidate: Candidate };

export function Presets({ source, revision, disabled, layout, apply, correct }: Props) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<PresetList>();
  const [name, setName] = useState("");
  const [choice, confirm] = useState<Choice>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const { signal } = controller;
    listPresets(source, signal).then(result => {
      if (signal.aborted) return;
      if (result.receipt.revision !== revision) throw new QueryError("changed", "changed");
      setList(result);
    }).catch(e => {
      if (!signal.aborted) setError(problem(e));
    });
    return () => controller.abort();
  }, [open, source, revision]);

  function close() {
    setOpen(false);
    setList(undefined);
    setName("");
    setError("");
    confirm(undefined);
  }

  async function run(action?: Choice) {
    setPending(true);
    setError("");
    try {
      if (action?.kind === "apply") {
        const { candidate } = action;
        const { csv, timeColumn } = candidate.preset;
        if (csv) {
          // The menu compares against the open header. Check the chosen reading before dropping signals.
          const checked = await listPresets({ ...source, csv, timeColumn }, undefined, candidate.name);
          if (checked.receipt.revision !== revision) throw new QueryError("changed", "changed");
          const match = checked.candidates[0];
          if (!match) {
            setError(t("No matching presets"));
            return;
          }
          if (JSON.stringify(match) !== JSON.stringify(candidate)) {
            confirm({ kind: "apply", candidate: match });
            return;
          }
        }
        await apply(matchingLayout(candidate));
      } else if (action?.kind === "delete") {
        await deletePreset(source, action.name);
      } else {
        await savePreset(source, action?.name ?? name, layout, action ? true : undefined);
      }
      close();
    } catch (e) {
      if (action?.kind === "apply" && e instanceof QueryError && ["settings", "column", "time", "csv"].includes(e.code)) {
        close();
        correct(problem(e));
      } else if (!action && e instanceof QueryError && e.code === "preset") {
        confirm({ kind: "overwrite", name });
      } else if (action?.kind === "overwrite" && e instanceof QueryError) {
        setError(e.message);
      } else {
        setError(action?.kind === "apply" ? problem(e) :
          e instanceof QueryError && e.code === "request" ? t("Check the preset name.") : t("Preset operation failed."));
      }
    } finally {
      setPending(false);
    }
  }

  const candidate = choice?.kind === "apply" ? choice.candidate : undefined;
  const missing = candidate?.missing ?? [];
  const hasLayout = layout.graphs.length > 0;
  return (
    <Popover open={open} onOpenChange={value => {
      if (!pending && !choice) value ? setOpen(true) : close();
    }}>
      <BasePopover.Trigger render={<Button ref={trigger} size="sm" variant="outline" disabled={disabled} />}>
        <PanelsTopLeft />{t("Presets")}
      </BasePopover.Trigger>
      <PopoverContent align="end" aria-label={t("Presets")} className="series-presets">
        <form onSubmit={event => {
          event.preventDefault();
          if (!name.trim() || !hasLayout || pending) return;
          setError("");
          if (list?.candidates.some(c => c.source === "user" && c.name === name)) confirm({ kind: "overwrite", name });
          else void run();
        }}>
          <WithFieldError action error={list && !choice && error}>
            <Input value={name} disabled={pending || !hasLayout} aria-label={t("Preset name")}
              placeholder={t("Preset name")} onChange={e => setName(e.target.value)} />
          </WithFieldError>
          <Button type="submit" size="sm" disabled={pending || !hasLayout || !name.trim()}>{t("Save")}</Button>
        </form>
        {!list && <InPlaceStatus className="h-[4lh] overflow-auto" tone={error && !choice ? "error" : "info"}>
          {!choice && error || t("Loading presets…")}
        </InPlaceStatus>}
        {list?.candidates.length === 0 && <span role="status">{t("No matching presets")}</span>}
        {list?.candidates.map(c => (
          <div key={c.name}>
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => {
              setError("");
              const action = { kind: "apply", candidate: c } as const;
              if (hasLayout || c.missing.length) confirm(action);
              else void run(action);
            }}>
              <span>{c.source === "plugin" ? <>{c.label}<small>{c.pluginName}</small></> : c.name}</span>
              <small>{t("{{matched}}/{{total}} match", { matched: c.matched.length, total: c.matched.length + c.missing.length })}</small>
            </Button>
            {c.source === "user" && <Button variant="ghost" size="icon-sm" disabled={pending} aria-label={t("Delete preset {{name}}", { name: c.name })}
              onClick={() => { setError(""); confirm({ kind: "delete", name: c.name }); }}>
              <Trash2 />
            </Button>}
          </div>
        ))}
        {!!list?.invalid.length && <details>
          <summary>{t("Invalid presets ({{n}})", { n: list.invalid.length })}</summary>
          {list.invalid.map(file => <div key={file}>{file}</div>)}
        </details>}
        {choice && <DangerConfirmation
          title={choice.kind === "delete" ? t("Delete preset?") : choice.kind === "overwrite" ? t("Overwrite preset?") :
            hasLayout ? t("Replace the current layout?") : t("Apply matching signals?")}
          description={choice.kind === "apply" ? choice.candidate.source === "plugin"
            ? choice.candidate.label + " · " + choice.candidate.pluginName : choice.candidate.name : choice.name}
          action={choice.kind === "delete" ? t("Delete") : choice.kind === "overwrite" ? t("Overwrite") : t("Apply")}
          pending={pending} error={error} returnFocus={trigger}
          onClose={() => { confirm(undefined); setError(""); }}
          onConfirm={() => void run(choice)}
        >
          {missing.length > 0 && <div className="series-missing">
            <strong>{t("Missing signals ({{n}})", { n: missing.length })}</strong>
            <ul>{missing.map(signal => <li key={signal} title={signal}>{displayName(signal, candidate?.preset.displayNames)}</li>)}</ul>
          </div>}
        </DangerConfirmation>}
      </PopoverContent>
    </Popover>
  );
}
