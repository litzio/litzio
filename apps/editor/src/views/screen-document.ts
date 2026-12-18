import type { AuthoredDocumentRequest } from "@litzio/plugin-sdk";
import type { DocumentCreationReceipt } from "../../shared/document-protocol.ts";
import type { HostClient } from "../host-client.ts";

export type ScreenDocumentInput = {
  name: string;
  authoring: AuthoredDocumentRequest["authoring"];
  images?: AuthoredDocumentRequest["images"];
  folder?: string;
  open?: boolean;
};

/** Accept explicit Host addresses, never a path relative to the daemon's working directory. */
export function isScreenDocumentPath(path: unknown): path is string {
  return typeof path === "string" && /^(?:\/|[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/i.test(path)
    && !/[\x00-\x1f]/.test(path) && !path.split(/[\\/]/).some(part => part === "." || part === "..");
}

/** The Host checks the real destination and publishes exclusively, including missing subfolders. */
export async function saveScreenDocument(client: HostClient, roots: string[], input: ScreenDocumentInput, signal?: AbortSignal): Promise<DocumentCreationReceipt> {
  signal?.throwIfAborted();
  client.assertCurrent();
  if (!input.authoring || typeof input.authoring !== "object") throw new Error("Document authoring input is required.");
  const folder = input.folder === undefined ? roots[0] : input.folder;
  if (!isScreenDocumentPath(folder)) throw new Error("Choose a folder on this Host to save the document.");
  if (typeof input.name !== "string" || !input.name.trim() || /[\\/:\x00-\x1f]/.test(input.name) || !input.name.endsWith(".md")) throw new Error("Use a .md filename without directory separators.");
  const response = await client.request("/api/document", {
    method: "PUT", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ path: `${folder.replace(/[\\/]$/, "")}/${input.name}`, authoring: input.authoring, images: input.images }),
  });
  const reply = await response.json();
  if (!response.ok || reply.error) throw new Error(reply.error ?? `HTTP ${response.status}`);
  return reply;
}
