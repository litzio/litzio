export type ScreenConfirmInput = { title: string; message?: string; confirmLabel: string };
/** Screen interactions; no Host identity, window state or renderer types. */
export type ScreenPickPathInput =
  | { kind: "pdf" | "folder" | "document"; initialPath?: string }
  | { kind: "file"; initialPath?: string; extensions?: string[] }
  | { kind: "newFile"; extension: string; defaultName?: string; initialPath?: string; title?: string };
export type ScreenPickedPath<Kind extends ScreenPickPathInput["kind"] = ScreenPickPathInput["kind"]> = { path: string; kind: Kind };
export type ScreenOpenDocumentResult =
  | { status: "opened"; path: string }
  | { status: "refused"; path: string; message: string };
