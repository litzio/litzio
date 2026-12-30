import { fragmentTargetLookup } from "@litzio/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { canEditEndnoteAt } from "./endnotes.ts";
import { referenceContext } from "./reference-context.ts";
import type { UiMessage } from "./ui-message.ts";

const fragmentTargets = new WeakMap<ProseMirrorNode, ReturnType<typeof fragmentTargetLookup>>();

export function fragmentTarget(doc: ProseMirrorNode, href: string): number | undefined {
  if (!href.startsWith("#")) return undefined;
  let lookup = fragmentTargets.get(doc);
  if (!lookup) {
    lookup = fragmentTargetLookup(referenceContext(doc));
    fragmentTargets.set(doc, lookup);
  }
  return lookup(href);
}

export function unresolvedLink(href: string): UiMessage {
  return { key: "Unresolved reference: no target labeled “{{label}}” in this document", values: { label: href.slice(1) } };
}

export function externalLinkUrl(href: string): string | undefined {
  const value = href.trim();
  if (!/^https?:\/\//i.test(value) || /\s/.test(value)) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") return url.href;
  } catch { /* Incomplete URL drafts cannot be opened. */ }
  return undefined;
}

export function openExternalLink(href: string): void {
  const url = externalLinkUrl(href);
  if (url) window.open(url, "_blank", "noopener");
}

/** The path portion of a relative Markdown destination, before decoding. */
export function relativeFileLink(href: string): string | undefined {
  const path = href.trim().split(/[?#]/, 1)[0]!;
  return path && !/^(?:[\\/]|[a-z][a-z\d+.-]*:)/i.test(path) ? path : undefined;
}

/** Resolve against the saved Host path. The Host checks the exact file on activation. */
export function resolveRelativeFileLink(href: string, documentPath: string): string | undefined {
  const encoded = relativeFileLink(href);
  const root = /^(?:[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\|\/)/i.exec(documentPath)?.[0];
  if (!encoded || !root) return undefined;
  let path: string;
  try { path = decodeURIComponent(encoded); }
  catch { return undefined; }
  if (/^[\\/]|\0/.test(path) || root !== "/" && /[\\:]/.test(path)) return undefined;

  const separator = root.endsWith("\\") ? "\\" : "/";
  const parts = documentPath.slice(root.length).split(separator).slice(0, -1);
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") {
      if (part.startsWith(".")) return undefined;
      parts.push(part);
    }
  }
  return root + parts.join(separator);
}

/** Assistant file links address a tab. Line and column suffixes are display references only. */
export function assistantFileLinkPath(href: string): string | undefined {
  let path = href.trim();
  let host = "";
  try {
    if (/^file:\/\//i.test(path)) {
      const url = new URL(path);
      if (url.pathname === "/") return undefined;
      path = url.pathname;
      host = url.hostname;
    }
    path = decodeURIComponent(path.replace(/#L\d+(?:-L\d+)?$/i, "").replace(/:\d+(?::\d+)?$/, ""));
  } catch {
    return undefined;
  }
  if (path.includes("\0")) return undefined;
  if (host) return "\\\\" + host + path.replaceAll("/", "\\");
  if (/^\/?[a-z]:[\\/]/i.test(path)) {
    const windowsPath = path.replace(/^\//, "").replaceAll("/", "\\");
    return windowsPath.charAt(0).toUpperCase() + windowsPath.slice(1);
  }
  if (/^\/(?!\/)/.test(path)) return path;
  return undefined;
}

/** ProseMirror normally finishes composition on mousedown, before handleClick runs. */
export function handleLinkMouseDown(view: EditorView, event: MouseEvent): boolean {
  if (!view.composing || !(event.ctrlKey || event.metaKey) ||
      !(event.target instanceof Element) || !event.target.closest("a[href]")) return false;
  event.preventDefault();
  return true;
}

type LinkModifiers = Pick<MouseEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

const opensInRead = (href: string, keys: LinkModifiers) =>
  !keys.ctrlKey && !keys.metaKey && !keys.altKey && !keys.shiftKey && !!externalLinkUrl(href);

// Browsers can resolve either leading separator against the app URL.
const blockedInRead = (href: string, editable: boolean) => !editable && /^[\\/]/.test(href.trimStart());

export function linkClickAction(href: string, editable: boolean, keys: LinkModifiers, hasFileHandler: boolean) {
  if (blockedInRead(href, editable)) return undefined;
  const fragment = href.startsWith("#");
  const file = relativeFileLink(href);
  if (file && !hasFileHandler) return undefined;
  // Read keeps the browser's own handling of modified clicks and of other destinations.
  if (!editable && href && !fragment && !file) return opensInRead(href, keys) ? "external" : "native";
  if (keys.altKey || keys.shiftKey || (editable && !keys.ctrlKey && !keys.metaKey)) return undefined;
  if (fragment) return "fragment";
  if (file) return "file";
  return externalLinkUrl(href) ? "external" : undefined;
}

/** Edit opens no link inside an endnote that is not being edited. Read treats endnotes like the body. */
const canOpenLinkAt = (view: EditorView, pos: number) => !view.editable || canEditEndnoteAt(view.state, pos);

/** Keep cursor feedback on the view DOM, outside ProseMirror's document content. */
export function bindLinkCursor(view: EditorView, hasFileHandler: boolean) {
  const { dom } = view;
  const win = dom.ownerDocument.defaultView!;
  const clear = () => dom.removeAttribute("data-link-pointer");
  function update(event: MouseEvent | KeyboardEvent) {
    if (event instanceof KeyboardEvent && !dom.matches(":hover")) return;
    const target = event instanceof MouseEvent ? event.target : dom.querySelector("a[href]:hover");
    const link = linkMarkAt(view, target);
    dom.toggleAttribute("data-link-pointer", !!link && !view.composing &&
      !!linkClickAction(link.href, view.editable, event, hasFileHandler) && canOpenLinkAt(view, link.pos));
  }
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  dom.addEventListener("mouseover", update, options);
  dom.addEventListener("mousemove", update, options);
  dom.addEventListener("mouseleave", clear, { signal: controller.signal });
  dom.addEventListener("compositionstart", clear, options);
  win.addEventListener("keydown", update, options);
  win.addEventListener("keyup", update, options);
  win.addEventListener("blur", clear, { signal: controller.signal });
  return () => { controller.abort(); clear(); };
}

/** ProseMirror calls handleClick only after a single click, excluding selection drags.
 * A comparison passes no follow handlers and opens only external links. */
export function handleLinkClick(view: EditorView, pos: number, event: MouseEvent, followFragment?: (href: string) => void, followFile?: (href: string) => void): boolean {
  if (view.composing || event.button !== 0 || event.detail !== 1 ||
      !canOpenLinkAt(view, pos)) return false;
  const href = linkMarkAt(view, event.target)?.href;
  if (href === undefined) return false;
  const action = linkClickAction(href, view.editable, event, !!followFile);
  if (action === "fragment" && followFragment) followFragment(href);
  else if (action === "file" && followFile) followFile(href);
  else if (action === "external") openExternalLink(href);
  else return false;
  event.preventDefault();
  return true;
}

/** Read view anchors have native click defaults. Fragment, file and external links belong to the editor:
 * leaving the page would replace the editor or ask about unsaved changes. This includes synthetic
 * activation (which has no ProseMirror mousedown/up pair). */
export function handleLinkActivation(view: EditorView, event: MouseEvent, followFragment?: (href: string) => void, followFile?: (href: string) => void): boolean {
  const href = linkMarkAt(view, event.target)?.href;
  if (href === undefined) return false;
  const file = relativeFileLink(href);
  const follow = href.startsWith("#") ? followFragment : file ? followFile
    : !view.editable && opensInRead(href, event) ? openExternalLink : undefined;
  // Root paths and relative links without a handler must never replace the editor page.
  if (!file && !follow && !blockedInRead(href, view.editable)) return false;
  event.preventDefault();
  if (!view.editable && event.detail === 0) follow?.(href);
  return true;
}

/** Read cancels Enter for the document, so a focused fragment, file or external link opens here. */
export function handleLinkKeyDown(view: EditorView, event: KeyboardEvent, followFragment?: (href: string) => void, followFile?: (href: string) => void): boolean {
  if (view.editable || view.composing || event.isComposing || event.key !== "Enter" ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const href = linkMarkAt(view, event.target)?.href;
  if (href === undefined) return false;
  const follow = href.startsWith("#") ? followFragment : relativeFileLink(href) ? followFile
    : externalLinkUrl(href) ? openExternalLink : undefined;
  if (!follow) return false;
  event.preventDefault();
  if (!event.repeat) follow(href);
  return true;
}

/** The explicit menu action also applies to a definition outside endnote editing. */
export function webMenuUrl(view: EditorView, source: EventTarget | null) {
  const link = linkMarkAt(view, source, true);
  if (link) return externalLinkUrl(link.href);
  if (source !== view.dom || !view.editable || !view.state.selection.empty) return;
  const mark = view.state.selection.$from.marks().find(mark => mark.type.name === "link");
  if (mark) return externalLinkUrl(mark.attrs.href);
}

function linkMarkAt(view: EditorView, source: EventTarget | null, menu = false) {
  const target = source instanceof Element ? source : null;
  const anchor = target?.closest("a[href]");
  if (!anchor || !view.dom.contains(anchor)) return undefined;
  // An endnote is aria-readonly in Read as well, where its links open like the body's.
  const boundary = target?.closest(view.editable && !menu ? '[contenteditable="false"], [aria-readonly="true"]' : '[contenteditable="false"]');
  if (boundary && boundary !== view.dom && view.dom.contains(boundary)) return undefined;
  // Only ordinary link marks, never anchors rendered by other NodeViews.
  const href = anchor.getAttribute("href")!;
  const pos = view.posAtDOM(anchor, 0);
  const mark = view.state.doc.nodeAt(pos)?.marks.find(mark => mark.type.name === "link" && mark.attrs.href === href);
  return mark ? { href, pos } : undefined;
}
