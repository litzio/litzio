import { useState, type MutableRefObject } from "react";
import type { DroppedFile } from "./shell/dropped-files.ts";

/** A file of this app, or files dropped from another program that the conversation view still has to check. */
export type ChatFiles = { path: string } | { dropped: DroppedFile[] };
/** Files to attach to one conversation view; `focus` moves the focus to its composer. */
export type ReferenceRequest = ChatFiles & { focus?: boolean };

/** Owns explicit file handoff independently of active tab changes. */
export function useAssistantReferenceHandoff({ assistantReturn, setAssistantOpen }: {
  assistantReturn: MutableRefObject<HTMLElement | null>;
  setAssistantOpen: (open: boolean) => void;
}) {
  const [referenceRequest, setReferenceRequest] = useState<ReferenceRequest>();

  function addToChat(files: ChatFiles, returnFocus: HTMLElement | null, focus = false): void {
    assistantReturn.current = returnFocus;
    setReferenceRequest({ ...files, focus });
    setAssistantOpen(true);
  }

  function consumeReference(request: ReferenceRequest): void {
    // A late acknowledgement must not clear a newer request, even for the same path.
    setReferenceRequest(previous => previous === request ? undefined : previous);
  }

  return { referenceRequest, addToChat, consumeReference };
}
