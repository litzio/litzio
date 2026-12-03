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

/** Resolve against the saved Host path. The opened-folder boundary is checked by the caller. */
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
    else if (part && part !== ".") parts.push(part);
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

/** ProseMirror calls handleClick only after a single click, excluding selection drags. */
export function handleLinkClick(view: EditorView, pos: number, event: MouseEvent, followFragment: (href: string) => void, followFile?: (href: string) => void): boolean {
  if (view.composing || event.button !== 0 || event.detail !== 1 ||
      (view.editable && !(event.ctrlKey || event.metaKey)) || event.altKey || event.shiftKey ||
      !canEditEndnoteAt(view.state, pos)) return false;
  const href = linkMarkHref(view, event);
  if (href === undefined) return false;
  if (href.startsWith("#")) followFragment(href);
  else if (followFile && relativeFileLink(href)) followFile(href);
  else if (view.editable && externalLinkUrl(href)) openExternalLink(href);
  else return false;
  event.preventDefault();
  return true;
}

/** Read view anchors have native click defaults. Fragment and file navigation belong to the editor,
 * including keyboard activation (which has no ProseMirror mousedown/up pair). */
export function handleLinkActivation(view: EditorView, event: MouseEvent, followFragment: (href: string) => void, followFile?: (href: string) => void): boolean {
  const href = linkMarkHref(view, event);
  if (href === undefined) return false;
  const follow = href.startsWith("#") ? followFragment : relativeFileLink(href) ? followFile : undefined;
  if (!follow) return false;
  event.preventDefault();
  if (!view.editable && event.detail === 0) follow(href);
  return true;
}

export function handleFileLinkKeyDown(view: EditorView, event: KeyboardEvent, followFile?: (href: string) => void): boolean {
  if (!followFile || view.editable || view.composing || event.isComposing || event.key !== "Enter" ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const href = linkMarkHref(view, event);
  if (href === undefined || !relativeFileLink(href)) return false;
  event.preventDefault();
  if (!event.repeat) followFile(href);
  return true;
}

function linkMarkHref(view: EditorView, event: Event): string | undefined {
  const target = event.target instanceof Element ? event.target : null;
  const anchor = target?.closest("a[href]");
  if (!anchor || !view.dom.contains(anchor)) return undefined;
  const boundary = target?.closest('[contenteditable="false"], [aria-readonly="true"]');
  if (boundary && boundary !== view.dom && view.dom.contains(boundary)) return undefined;
  // Only ordinary link marks, never anchors rendered by other NodeViews.
  const href = anchor.getAttribute("href")!;
  const mark = view.state.doc.nodeAt(view.posAtDOM(anchor, 0))?.marks.find(mark => mark.type.name === "link" && mark.attrs.href === href);
  return mark ? href : undefined;
}
