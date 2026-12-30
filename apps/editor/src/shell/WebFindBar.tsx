import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WebBridge, WebSearch } from "../../shared/web-tab.ts";
import { FIND_SHORTCUT } from "../shortcuts.ts";
import { FindControls } from "../ui/FindControls.tsx";
import { modalOpen } from "./useShellShortcuts.ts";

/** Find in page, one row under the address. Floating over the page would replace it with a still image. */
export function WebFindBar({ web, id, active, available, onClose }: {
  web: WebBridge; id: string; active: boolean; available: boolean; onClose(): void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [found, setFound] = useState<{ current: number; total: number }>();
  const [focusRequest, setFocusRequest] = useState(0);
  useEffect(() => web.subscribe(event => {
    if (event.id === id && "found" in event) setFound(event.found ?? undefined);
  }), [web, id]);
  useLayoutEffect(() => {
    if (!focusRequest) return;
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, [focusRequest]);
  const search = (value: string, matchCase: boolean, step?: WebSearch["step"]) => {
    if (!value) setFound(undefined);
    void web.run(id, "find", { text: value, matchCase, step }).catch(() => setFound(undefined));
  };
  const move = (step: 1 | -1) => { if (text) search(text, caseSensitive, step); };
  useEffect(() => {
    if (!active) return;
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || modalOpen()) return;
      if (available && FIND_SHORTCUT.matches(event)) {
        event.preventDefault();
        if (!open) search(text, caseSensitive);
        setOpen(true);
        setFocusRequest(request => request + 1);
      } else if (open && event.key === "F3" && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        move(event.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!open) return null;
  const close = () => {
    setOpen(false);
    search("", caseSensitive);
    onClose();
  };
  return <div className="web-find document-find-row" role="search" aria-label={t("Find in page")}
    onKeyDown={event => {
      if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); close(); }
    }}>
    <FindControls input={input} label={t("Find in page")} text={text} found={available ? found : undefined} caseSensitive={caseSensitive}
      onText={value => { setText(value); search(value, caseSensitive); }}
      onCaseSensitive={value => { setCaseSensitive(value); search(text, value); }}
      onMove={move} onClose={close} />
  </div>;
}
