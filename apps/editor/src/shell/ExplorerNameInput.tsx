import { useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input.tsx";
import { isNewItemName, validFileStem } from "../../shared/file-operations.ts";
import type { FolderEntry } from "../../shared/document-protocol.ts";
import type { HostClient } from "../host-client.ts";
import { messageOf } from "../document-session.ts";
import { FieldError } from "../ui/primitives.tsx";

type NewKind = "file" | "folder";
export type CreateExplorerItem = (kind: NewKind, root: string, parent: string, name: string, client: HostClient) => Promise<string | undefined>;
export type ExplorerNameTarget =
  | { kind: NewKind; parent: string }
  | { kind: "rename"; entry: FolderEntry };
export type ExplorerNameEdit = ExplorerNameTarget & { id: number; root: string; origin: HTMLElement; client: HostClient };

export function ExplorerNameInput({ edit, disabled, submit, finish, cancel }: {
  edit: ExplorerNameEdit;
  disabled: boolean;
  submit(name: string): Promise<string | undefined>;
  finish(path?: string): void;
  cancel(): void;
}) {
  const { t } = useTranslation();
  const initialName = edit.kind === "rename" ? edit.entry.name : "";
  const dot = initialName.lastIndexOf(".");
  const extension = dot > 0 ? initialName.slice(dot) : "";
  const [name, setName] = useState(initialName);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const pointerOutside = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const errorId = useId();

  useLayoutEffect(() => {
    const node = input.current;
    node?.focus();
    node?.setSelectionRange(0, initialName.length - extension.length);
  }, [initialName, extension]);

  useLayoutEffect(() => {
    if (!pending && error) input.current?.focus({ preventScroll: true });
  }, [pending, error]);

  // Wait for the outside click to land before removing the row. Removing it on
  // pointerdown would move the target row out from under the pointer.
  useLayoutEffect(() => {
    const inRow = (target: EventTarget | null) => field.current?.closest("li")?.contains(target as Node);
    const pointerDown = (event: PointerEvent) => { pointerOutside.current = !inRow(event.target); };
    const outside = (event: MouseEvent) => {
      pointerOutside.current = false;
      if (!submitting.current && !inRow(event.target)) cancel();
    };
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("click", outside, true);
    document.addEventListener("contextmenu", outside, true);
    return () => {
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("click", outside, true);
      document.removeEventListener("contextmenu", outside, true);
    };
  }, [cancel]);

  async function confirm() {
    if (disabled || submitting.current) return;
    const trimmed = edit.kind === "rename" ? name : name.trim();
    const hasExtension = trimmed.toLowerCase().endsWith(extension.toLowerCase());
    const stem = extension && hasExtension ? trimmed.slice(0, -extension.length) : trimmed;
    if (edit.kind === "rename" && stem + extension === initialName) { cancel(); return; }
    if (edit.kind === "rename" ? !validFileStem(stem) : !isNewItemName(trimmed)) {
      setError(t(edit.kind === "rename" ? "Enter a valid file name without an extension or directory path."
        : edit.kind === "file" ? "Enter a file name without a directory path." : "Enter a folder name without a directory path."));
      return;
    }
    const leaf = edit.kind === "rename" ? stem
      : edit.kind === "file" && !/\.md$/i.test(trimmed) ? trimmed + ".md" : trimmed;
    submitting.current = true;
    setPending(true);
    setError("");
    try { finish(await submit(leaf)); }
    catch (cause) { setError(messageOf(cause)); }
    finally { submitting.current = false; setPending(false); }
  }

  return <div className="explorer-name-field" ref={field}
    onClick={event => event.stopPropagation()}
    onContextMenu={event => event.stopPropagation()}>
    <Input ref={input} compact
      data-testid={edit.kind === "rename" ? undefined : `new-${edit.kind}-name`}
      aria-label={t(edit.kind === "rename" ? "File name" : edit.kind === "file" ? "New document name" : "New folder name")}
      aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
      aria-busy={pending || undefined}
      readOnly={pending} value={name}
      onChange={event => { setName(event.target.value); setError(""); }}
      onBlur={event => {
        // A pointer-induced blur has no keyboard event. Click handles it after
        // the pointer's target operation; Tab is handled before browser traversal.
        if (!submitting.current && event.relatedTarget && !field.current?.contains(event.relatedTarget) &&
            !pointerOutside.current) cancel();
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          if (!submitting.current) cancel();
        } else if (event.key === "Enter") { event.preventDefault(); void confirm(); }
      }} />
    <FieldError id={errorId} passive side="top">{error}</FieldError>
  </div>;
}
