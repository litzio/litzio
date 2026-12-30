import type { ScreenBounds } from "./desktop-bridge.ts";
import { isEditorFile } from "./text-files.ts";

export type WebPage = {
  url: string;
  title: string;
  icon?: string;
  loading: boolean;
  shown: boolean;
  back: boolean;
  forward: boolean;
  error?: "blocked" | "connection" | "certificate" | "expired";
};

export type WebAction = "create" | "close" | "navigate" | "back" | "forward" | "reload" | "stop" | "external"
  | "focus" | "show" | "hide" | "capture";
export type WebEvent = { id: string } & ({ page: WebPage } | { focused: true } | { shortcut: KeyboardEventInit });
export type WebBridge = {
  run(id: string, action: WebAction, value?: string | (ScreenBounds & { fullscreen: boolean })): Promise<void>;
  subscribe(listener: (event: WebEvent) => void): () => void;
};

export function webUrl(value: unknown): URL | undefined {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return;
  const url = URL.parse(value);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return;
  url.username = url.password = "";
  return url;
}

const ip = (name: string) => name.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(name);
const local = (name: string) => name === "localhost" || name.endsWith(".localhost") || ip(name);

export function withoutCredentials(value: string) {
  if (!value.includes("@")) return value;
  const url = URL.parse(value.trim());
  return url?.username || url?.password ? webUrl(value.trim())?.href ?? value : value;
}

export type Address = { kind: "url" | "search"; url: string } | { kind: "file" | "invalid" | "empty" };

/** The command center only uses explicit addresses. Never send a local path to search. */
export function webAddress(input: string): Address {
  const text = input.trim();
  if (!text) return { kind: "empty" };
  if (/^["']?(?:[a-z]:[\\/]|[\\/]{2}|file:)/i.test(text) || text.includes("\\")) return { kind: "file" };
  if (/^https?:/i.test(text)) {
    const url = webUrl(text);
    return url ? { kind: "url", url: url.href } : { kind: "invalid" };
  }
  const scheme = /^[a-z][\w+.-]*:/i.test(text);
  if (scheme && !/^[^/:?#\s]+:\d+(?:[/?#]|$)/.test(text)) return { kind: "invalid" };
  const candidate = !/\s/.test(text) && URL.parse("https://" + text);
  if (candidate && !candidate.username && !candidate.password) {
    const name = candidate.hostname;
    const host = text.split(/[/?#]/, 1)[0]!.replace(/:\d+$/, "");
    if (local(name) && (!ip(name) || ip(host))) {
      return { kind: "url", url: new URL("http://" + text).href };
    }
    // Short dotted filenames and version numbers are common document queries.
    if (/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i.test(name) &&
        !isEditorFile(name) && !/\.(?:pdf|html?|csv|png|jpe?g|docx?|xlsx?|pptx?|zip|js|ts|hwpx?)$/i.test(name)) {
      return { kind: "url", url: candidate.href };
    }
  }
  if (scheme) return { kind: "invalid" };
  return { kind: "search", url: "https://www.google.com/search?" + new URLSearchParams({ q: text }) };
}

export function webNavigation(key: KeyboardEventInit) {
  if (key.isComposing || key.shiftKey || key.metaKey) return;
  if (key.altKey && !key.ctrlKey) {
    if (key.key === "ArrowLeft") return "back";
    if (key.key === "ArrowRight") return "forward";
  } else if (!key.altKey) {
    if (key.ctrlKey && key.key?.toLowerCase() === "l") return "address";
    if (key.ctrlKey ? key.key?.toLowerCase() === "r" : key.key === "F5") return "reload";
  }
}

/** Only these keystrokes can leave a third-party page. The shell resolves its own availability. */
export function forwardsWebKey(key: KeyboardEventInit, fullscreen: boolean) {
  if (key.isComposing || key.metaKey) return false;
  if (webNavigation(key)) return true;
  if (key.altKey) return false;
  if (!key.ctrlKey) return key.key === "F11" && !key.shiftKey;
  if (key.key === "Tab") return fullscreen;
  const name = key.key?.toLowerCase();
  return key.shiftKey ? name === "y" || name === "f7" || name === "t"
    : name === "/" || name === "s" || name === "w";
}
