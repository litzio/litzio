import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, X } from "lucide-react";
import { ASSISTANT, type AiProvider, type AssistantFileReference, type AssistantSkills } from "../../shared/assistant.ts";
import type { createAssistantRequest } from "../assistant-api.ts";
import { Button } from "@/components/ui/button.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { hangulJamo, searchJamo } from "../qwerty-hangul.ts";
import { FieldError } from "../ui/primitives.tsx";

type Request = ReturnType<typeof createAssistantRequest>;
export type ComposerDraft = ReturnType<typeof useComposerDraft>;

/**
 * Draft text, attachments, the `/` skill picker and caret placement.
 * The caller owns this state for the panel's lifetime, so a hidden panel or another conversation keeps the draft.
 */
export function useComposerDraft({ request, open, provider, initialMessage = "" }: { request: Request; open: boolean; provider: AiProvider | ""; initialMessage?: string }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState(initialMessage);
  const [references, setReferences] = useState<AssistantFileReference[]>([]);
  const [mention, setMention] = useState<{ start: number; end: number; query: string } | null>(null);
  const [skillCatalog, setSkillCatalog] = useState<AssistantSkills>();
  const [skillProblem, setSkillProblem] = useState("");
  const [candidateIndex, setCandidateIndex] = useState(0);
  const referenceCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (referenceCaret.current === null) return;
    // Apply selection with the controlled value, before another input can arrive.
    const position = referenceCaret.current; referenceCaret.current = null;
    input.current?.setSelectionRange(position, position);
  }, [message]);
  const addReference = (file: AssistantFileReference) => {
    setReferences(previous => {
      if (previous.some(value => samePath(value.path, file.path))) return previous;
      return [...previous, file];
    });
  };
  const reuse = (text: string) => {
    const next = message.trim() ? `${message.replace(/\s+$/, "")}\n${text}` : text;
    referenceCaret.current = next.length; setMessage(next); setMention(null);
    input.current?.focus();
  };
  const mentionOpen = mention !== null;
  useEffect(() => {
    if (!mentionOpen || !open) return;
    let alive = true;
    setSkillCatalog(undefined); setSkillProblem("");
    void request<AssistantSkills>(`${ASSISTANT.skillsRoute}?provider=${provider}`)
      .then(value => { if (alive) setSkillCatalog(value); })
      .catch(error => { if (alive) setSkillProblem(error.message); });
    return () => { alive = false; };
  }, [mentionOpen, open, provider]);
  const chooseReference = (file: AssistantFileReference) => {
    if (file.kind === "skill") addReference(file);
    if (mention) {
      const replacement = file.kind === "skill" ? `$${file.name} ` : "";
      referenceCaret.current = mention.start + replacement.length;
      setMessage(message.slice(0, mention.start) + replacement + message.slice(mention.end));
    }
    setMention(null); input.current?.focus();
  };
  const removeReference = (path: string) => {
    const skill = references.find(file => file.path === path && file.kind === "skill");
    if (skill) setMessage(value => value.split(/(\s+)/).filter(part => part !== `$${skill.name}`).join(""));
    setReferences(previous => {
      const remaining = previous.filter(file => file.path !== path && !(skill && file.kind === "skill" && file.name === skill.name));

      return remaining;
    });
  };
  const change = (value: string, end: number) => {
    setReferences(previous => {
      const remaining = previous.filter(file => file.kind !== "skill" || hasSkillToken(value, file.name));
      return remaining;
    });
    setMessage(value); const match = /(?:^|\s)\/([^\s]*)$/.exec(value.slice(0, end));
    if (match && !mentionOpen) { setSkillCatalog(undefined); setSkillProblem(""); }
    setMention(match && provider ? { start: end - match[1].length - 1, end, query: match[1] } : null); setCandidateIndex(0);
  };
  const dropSkills = () => {
    const tokens = new Set(references.filter(file => file.kind === "skill").map(file => "$" + file.name));
    setMessage(value => value.split(/(\s+)/).filter(part => !tokens.has(part)).join(""));
    setReferences(previous => previous.filter(file => file.kind !== "skill"));
    setMention(null);
  };
  const closeMention = () => setMention(null);
  const clear = () => { setMessage(""); setReferences([]); setMention(null); };
  // Keep drafts written while an opening is unresolved with that conversation. Ordinary panel drafts
  // still accompany an explicit New conversation or history selection.
  /** Changes when the composer moves to another conversation. */
  const place = useRef(0);
  const parked = useRef(new Map<string, { text: string; files: AssistantFileReference[] }>());
  const switchDraft = (owner: string | undefined, opening: boolean, next?: string) => {
    if (owner === next) return;
    place.current++;
    const saved = parked.current.get(next ?? "");
    if (opening || saved) {
      if (message || references.length) parked.current.set(owner ?? "", { text: message, files: references });
      setMessage(saved?.text ?? "");
      setReferences(saved?.files ?? []);
      parked.current.delete(next ?? "");
    }
    closeMention();
  };
  return { switchDraft, place, input, message, references, mention, skillCatalog, skillProblem, candidateIndex, setCandidateIndex,
    addReference, reuse, chooseReference, removeReference, change, dropSkills, closeMention, clear };
}

type Choice = AssistantSkills["skills"][number] & { kind: "skill" | "command" };

function slashMatches(query: string, skills: AssistantSkills["skills"], compact: boolean): Choice[] {
  const options: Choice[] = skills.map(skill => ({ ...skill, kind: "skill" }));
  if (compact) options.unshift({ kind: "command", path: "", name: "compact", displayName: i18n.t("Summarize conversation"),
    description: i18n.t("Summarizes the conversation so far to free up context. The conversation stays on screen.") });
  const search = (needle: string, normalize: (word: string) => string) => {
    const ranked: Choice[][] = [[], [], [], []];
    for (const option of options) {
      const name = normalize(option.name), label = normalize((option.displayName ?? "") + (option.kind === "command" ? " 정리 요약 압축" : ""));
      const rank = name.startsWith(needle) ? 0 : name.includes(needle) ? 1 : label.includes(needle) ? 2 : normalize(option.description).includes(needle) ? 3 : -1;
      ranked[rank]?.push(option);
    }
    return ranked.flat();
  };
  const direct = search(query.toLocaleLowerCase(), word => word.toLocaleLowerCase());
  const jamo = !direct.length && searchJamo(query);
  return jamo ? search(jamo, word => hangulJamo(word.toLocaleLowerCase())) : direct;
}

/** Attachments, the skill picker and the box of the composer form: the message field with `controls` as its last line. */
export function AssistantComposer({ draft, compact, previews, uploading, disabled, placeholder, portalContainer, controls, onSend, onPasteImages }: {
  compact?: { disabled: boolean; run(): void }; draft: ComposerDraft; previews: Record<string, string>; uploading: boolean; disabled: boolean; placeholder: string; portalContainer: HTMLElement | null; controls: ReactNode;
  onSend(): void; onPasteImages(images: File[]): void;
}) {
  const { input, message, references, mention, skillCatalog, skillProblem, candidateIndex, setCandidateIndex, chooseReference } = draft;
  const matches = mention ? slashMatches(mention.query, skillCatalog?.skills ?? [], !!compact) : [];
  const showSkillOptions = mention !== null && (!skillProblem || !!matches.length);
  const selected = matches[candidateIndex] ?? matches[0];
  const listId = useId(), menu = useRef<HTMLDivElement>(null);
  const choose = (choice: Choice) => {
    if (choice.kind === "command" && compact?.disabled) return;
    chooseReference(choice);
    if (choice.kind === "command") compact?.run();
  };
  useLayoutEffect(() => {
    const element = menu.current, form = input.current?.form;
    if (!element || !portalContainer || !form) return;
    const measure = () => {
      const top = element.parentElement!.getBoundingClientRect().top - portalContainer.getBoundingClientRect().top;
      element.style.maxHeight = "calc(" + top + "px - var(--space-3))";
    };
    const observer = new ResizeObserver(measure);
    observer.observe(portalContainer); observer.observe(form); measure();
    return () => observer.disconnect();
  }, [showSkillOptions, portalContainer]);
  useLayoutEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [candidateIndex, mention?.query, selected?.path]);
  const skillErrorId = useId();
  const skillError = mention && (skillProblem || skillCatalog?.errors.map(error => `${error.path}: ${error.message}`).join("; "));
  return <>
    <ReferenceChips composer uploading={uploading} previews={previews} references={references} remove={draft.removeReference} />
    <div className="assistant-input">
    {showSkillOptions ? <div className="assistant-slash" ref={menu}>
      <div className="assistant-reference-options" role="listbox" id={listId} aria-label={i18n.t("Commands and skills")}>
        {matches.map((file, index) => {
          const blocked = file.kind === "command" && compact?.disabled;
          return <Button variant="ghost" size="sm" type="button" role="option" id={listId + index}
            aria-selected={selected === file} aria-disabled={blocked} key={file.path} title={file.path || undefined}
            onMouseDown={event => event.preventDefault()} onClick={() => choose(file)}>
            <span>/{file.name}</span>
            <small className="type-helper">{blocked ? i18n.t("Available after the response finishes") :
              file.displayName && file.displayName !== file.name ? file.displayName : file.description}</small>
          </Button>;
        })}
        {!skillCatalog && !skillProblem ? <p role="status">{i18n.t("Loading skills…")}</p> : null}
        {!matches.length && skillCatalog ? <p>{i18n.t("No matching skills.")}</p> : null}
      </div>
      {selected ? <div className="assistant-slash-description type-helper" aria-live="polite" title={selected.description}>{selected.description}</div> : null}
    </div> : null}
    <textarea onPaste={event => {
      const images = Array.from(event.clipboardData.items).filter(item => item.kind === "file" && item.type.startsWith("image/"))
        .map(item => item.getAsFile()).filter((file): file is File => !!file);
      if (!images.length) return;
      event.preventDefault();
      onPasteImages(images);
    }} ref={input} aria-controls={showSkillOptions ? listId : undefined} aria-expanded={showSkillOptions ? true : undefined}
      aria-describedby={skillError ? skillErrorId : undefined}
      aria-activedescendant={showSkillOptions && selected ? listId + matches.indexOf(selected) : undefined}
      aria-label={i18n.t("Message assistant")} placeholder={placeholder} value={message}
      onChange={event => draft.change(event.target.value, event.target.selectionStart)}
      disabled={disabled} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (mention && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          draft.closeMention();
          return;
        }
        if (showSkillOptions && matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          setCandidateIndex(index => (index + step + matches.length) % matches.length);
          return;
        }
        if (event.key !== "Enter" || event.shiftKey) return;
        event.preventDefault();
        // A pending slash query also blocks sending when loading the options fails.
        if (showSkillOptions && selected) choose(selected);
        if (!mention) onSend();
      }} />
    {controls}
    </div>
    <FieldError id={skillErrorId} portalContainer={portalContainer}>{skillError ? `${i18n.t("Could not load some skills.")} ${skillError}` : null}</FieldError>
  </>;
}

export function ReferenceChips({ references, remove, previews, composer = false, uploading = false }: {
  references: AssistantFileReference[]; remove?(path: string): void; previews: Record<string, string>; composer?: boolean; uploading?: boolean;
}) {
  let imageNumber = 0;
  const files = references.map(file => {
    const number = file.pastedImage ? ++imageNumber : 0;
    return { file, number, name: number ? i18n.t("Image {{number}}", { number }) : file.kind === "skill" ? `$${file.name}` : file.name,
      preview: file.pastedImage ? previews[file.path] : undefined };
  });
  const thumbnails = composer ? files.filter(({ preview }) => preview) : [];
  const chips = composer ? files.filter(({ preview }) => !preview) : files;
  return <>
    {chips.length ? <span className="assistant-references">{chips.map(({ file, name, preview }) => <span className="assistant-reference type-helper" key={file.path}>
      <Tooltip><TooltipTrigger render={<span tabIndex={0} />} >
        {preview ? <img className="assistant-reference-preview" src={preview} alt="" /> : null}{name}{file.unavailable ? ` · ${i18n.t("Unavailable")}` : ""}
      </TooltipTrigger><TooltipContent className="break-all">{file.path}</TooltipContent></Tooltip>
      {remove ? <Button type="button" variant="ghost" size="icon-sm" aria-label={i18n.t("Remove reference: {{name}}", { name: file.pastedImage ? name : file.name })}
        onClick={() => remove(file.path)}><X /></Button> : null}
    </span>)}</span> : null}
    {thumbnails.length || uploading ? <div className="assistant-image-previews">
      {thumbnails.map(({ file, name, number, preview }) => <Tooltip key={file.path}>
        <TooltipTrigger render={<span className="assistant-image-preview" tabIndex={0} />}>
          <img src={preview} alt={name} />
          <Button type="button" variant="outline" size="icon-sm" aria-label={i18n.t("Remove image {{number}}", { number })} onClick={() => remove?.(file.path)}><X /></Button>
        </TooltipTrigger>
        <TooltipContent>{name}</TooltipContent>
      </Tooltip>)}
      {uploading ? <span className="assistant-image-upload type-helper" role="status">
        <LoaderCircle className="animate-spin" aria-hidden="true" /><span aria-hidden="true">{i18n.t("In progress")}</span>
        <span className="sr-only">{i18n.t("Uploading images…")}</span>
      </span> : null}
    </div> : null}
  </>;
}

export function hasSkillToken(text: string, name: string) { return text.split(/\s+/).includes(`$${name}`); }

function samePath(a: string, b: string) {
  const normalize = (value: string) => /^[a-z]:|^\\\\/i.test(value) ? value.replaceAll("\\", "/").toLowerCase() : value;
  return normalize(a) === normalize(b);
}
