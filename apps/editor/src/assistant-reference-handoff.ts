import { useState, type MutableRefObject } from "react";

/** A file to attach to one conversation view; `focus` moves the focus to its composer. */
export type ReferenceRequest = { path: string; focus?: boolean };

/** Owns explicit file handoff independently of active tab changes. */
export function useAssistantReferenceHandoff({ assistantReturn, setAssistantOpen }: {
  assistantReturn: MutableRefObject<HTMLElement | null>;
  setAssistantOpen: (open: boolean) => void;
}) {
  const [referenceRequest, setReferenceRequest] = useState<ReferenceRequest>();

  function addToChat(path: string, returnFocus: HTMLElement | null, focus = false): void {
    assistantReturn.current = returnFocus;
    setReferenceRequest({ path, focus });
    setAssistantOpen(true);
  }

  function consumeReference(request: ReferenceRequest): void {
    // A late acknowledgement must not clear a newer request, even for the same path.
    setReferenceRequest(previous => previous === request ? undefined : previous);
  }

  return { referenceRequest, addToChat, consumeReference };
}
