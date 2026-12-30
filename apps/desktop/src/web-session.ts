import type { Session } from "electron";
import { daemonPort } from "../../editor/server/daemon-state.ts";

export type WebWindowKind = "tab" | "background" | "popup";

/** Chromium reports a sized or chromeless window.open as a new window. Shift+click has no features. */
export function webWindowKind({ disposition, features }: { disposition: string; features: string }): WebWindowKind {
  if (disposition === "new-window" && features) return "popup";
  return disposition === "background-tab" ? "background" : "tab";
}

export function protectWebSession(session: Session, connectedPort: () => number | undefined) {
  const ports = new Set([daemonPort("stable"), daemonPort("beta"), daemonPort("development")]);
  const blocked = (url: URL) => {
    const port = Number(url.port || (url.protocol === "http:" || url.protocol === "ws:" ? 80
      : url.protocol === "https:" || url.protocol === "wss:" ? 443 : 0));
    return ports.has(port) || port === connectedPort();
  };
  session.setPermissionCheckHandler(() => false);
  session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.webRequest.onBeforeRequest(({ url, resourceType }, answer) => {
    const target = URL.parse(url);
    const frame = resourceType === "mainFrame" || resourceType === "subFrame";
    answer({ cancel: !target || blocked(target) || (frame && !["http:", "https:"].includes(target.protocol)) });
  });
  return blocked;
}
