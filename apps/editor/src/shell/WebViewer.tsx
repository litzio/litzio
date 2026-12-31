import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Globe, LoaderCircle, Monitor, RotateCw, Star, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { webNavigation, type WebBridge, type WebPage } from "../../shared/web-tab.ts";
import { InPlaceStatus } from "../ui/primitives.tsx";
import type { ViewTab } from "../views/view-page.ts";
import { modalOpen } from "./useShellShortcuts.ts";
import { WebAddress } from "./WebAddress.tsx";
import { WebStart } from "./WebStart.tsx";
import type { WebLists } from "./web-library.ts";
import { WebFindBar } from "./WebFindBar.tsx";
import { watchWebArea } from "./web-area.ts";
import "./web-viewer.css";

export function WebIcon({ page }: { page?: WebPage }) {
  if (page?.loading) return <LoaderCircle aria-hidden="true" className="animate-spin" />;
  if (page?.icon && !page.error) return <img className="web-icon" src={page.icon} alt="" />;
  return <Globe aria-hidden="true" />;
}

export function webTitle(page?: WebPage, initial = "") {
  return page?.title || URL.parse(page?.url ?? initial)?.host;
}

/** Pages open and close tabs in main. Listen here even when the opener's viewer is already gone. */
export function useWebWindows(web: WebBridge | undefined, open: (id: string, opener: string, background: boolean) => void, close: (id: string) => void) {
  const latest = useRef({ open, close });
  latest.current = { open, close };
  useEffect(() => web?.subscribe(event => {
    if ("opener" in event) latest.current.open(event.id, event.opener, event.background);
    else if ("closed" in event) latest.current.close(event.id);
  }), [web]);
}

export function WebViewer({ lists, id, web, tab, active, visible, onChange, onFocus }: {
  lists: WebLists; id: string; web: WebBridge; tab: NonNullable<ViewTab["web"]>; active: boolean; visible: boolean;
  onChange(page: WebPage): void; onFocus(): void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  const { initial, page } = tab;
  const [started, setStarted] = useState(!tab.deferred || visible);
  if (!started && visible) setStarted(true);
  const url = page?.url ?? initial;
  const site = URL.parse(url)?.host ?? "";
  const ready = !!page?.shown && !page.error && !unavailable;
  const favorite = lists.library.favorites.some(entry => entry.url === url);
  const starLabel = t(favorite ? "Remove from favorites" : "Add to favorites");
  const returning = useRef(false);
  const opening = useRef(!!tab.opener);
  const run = (action: Parameters<WebBridge["run"]>[1], value?: string) => {
    void web.run(id, action, value).catch(() => setUnavailable(true));
  };
  const navigate = (target: string) => run("navigate", target);
  const latest = useRef({ onChange, onFocus });
  latest.current = { onChange, onFocus };
  useLayoutEffect(() => {
    if (!started) return;
    const unsubscribe = web.subscribe(event => {
      if (event.id !== id) return;
      if ("page" in event) latest.current.onChange(event.page);
      else if ("visit" in event) lists.dispatch({ type: "visit", page: event.visit, refresh: event.refresh });
      else if ("focused" in event) {
        // Native focus can leave the address field without a DOM blur. Base UI dismisses
        // menus on an outside press and popovers on an outside click.
        input.current?.blur();
        latest.current.onFocus();
        if (document.querySelector('.ui-portal [data-slot$="menu-content"], .ui-portal [data-slot="popover-content"]')) {
          canvas.current?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
          canvas.current?.click();
        }
      } else if ("shortcut" in event) {
        const key = event.shortcut;
        // Dialog finalFocus can return to this DOM proxy after a web-originated command.
        if (key.key === "/" || key.key === "F7") {
          returning.current = true;
          canvas.current?.focus();
          returning.current = false;
        }
        window.dispatchEvent(new KeyboardEvent("keydown", { ...key, cancelable: true }));
      }
    });
    run("create");
    if (initial) run("navigate", initial);
    else if (!tab.opener) input.current?.focus();
    else if (visible) canvas.current?.focus();
    return () => { unsubscribe(); void web.run(id, "close").catch(() => {}); };
  }, [id, web, initial, started, lists.dispatch]);
  useLayoutEffect(() => {
    if (!visible || !ready) return;
    const stop = watchWebArea(web, id, canvas.current!);
    // A new tab takes focus once its page is shown, unless the user has moved it meanwhile.
    if (opening.current && document.activeElement === canvas.current) run("focus");
    opening.current = false;
    return stop;
  }, [web, id, visible, ready]);
  useLayoutEffect(() => {
    if (!active) return;
    const key = (event: KeyboardEvent) => {
      const action = webNavigation(event);
      if (!action || event.defaultPrevented || modalOpen()) return;
      event.preventDefault();
      if (action === "address") {
        input.current?.focus();
        input.current?.select();
      } else if (url) run(action);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [active, url, id, web]);
  const control = (action: "back" | "forward" | "reload" | "stop" | "external", label: string, Icon: typeof ArrowLeft, disabled: boolean) =>
    <Tooltip><TooltipTrigger render={<Button type="button" variant="ghost" size="icon-sm" disabled={disabled}
      aria-label={label} onClick={() => run(action)} />}><Icon /></TooltipTrigger><TooltipContent side="top">{label}</TooltipContent></Tooltip>;
  return <div className="web-viewer">
    <div className="web-toolbar" role="toolbar" aria-label={t("Web tab controls")}>
      {control("back", t("Back"), ArrowLeft, !page?.back)}
      {control("forward", t("Forward"), ArrowRight, !page?.forward)}
      {page?.loading ? control("stop", t("Stop loading"), X, false) : control("reload", t("Reload"), RotateCw, !url)}
      <WebAddress input={input} url={url} library={lists.library} navigate={navigate} />
      <Tooltip><TooltipTrigger render={<Button type="button" variant="ghost" size="icon-sm"
        aria-label={starLabel} aria-pressed={favorite} disabled={!ready || !url || page?.loading}
        onClick={() => lists.dispatch(favorite ? { type: "remove", url }
          : { type: "add", entry: { url, title: page?.title || site } })} />}>
        <Star fill={favorite ? "currentColor" : "none"} />
      </TooltipTrigger><TooltipContent side="top">{starLabel}</TooltipContent></Tooltip>
      {control("external", t("Open in browser"), Monitor, !url || page?.error === "blocked")}
    </div>
    <WebFindBar web={web} id={id} active={active} available={ready} onClose={() => canvas.current?.focus()} />
    {!url && !ready && !page?.error && !unavailable && !tab.opener
      ? <WebStart lists={lists} navigate={navigate} /> : <div className="web-area">
      <canvas ref={canvas} id={`snapshot-${id}`} width={0} height={0} tabIndex={ready ? 0 : -1}
        aria-label={t("Web page")} onFocus={() => { if (!returning.current && !canvas.current?.dataset.capture) run("focus"); }} />
      {page?.error || unavailable ? <InPlaceStatus tone="error">{page?.error === "blocked" ? t("This address cannot be opened.")
        : page?.error === "expired" ? t("The certificate for {{site}} has expired. The page was not opened.", { site })
        : page?.error === "certificate" ? t("The certificate for {{site}} is invalid. The page was not opened.", { site })
        : t("Could not connect to {{site}}. Check the address and your internet connection.", { site })}</InPlaceStatus>
        : url && !ready ? <InPlaceStatus>{t("Loading…")}</InPlaceStatus> : null}
    </div>}
  </div>;
}
