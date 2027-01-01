import type { JsonValue } from "./plugin-storage.ts";

/** The current Litzio display language of the window rendering the screen. */
export type ScreenLanguage = "ko" | "en";
export type ScreenConfirmInput = { title: string; message?: string; confirmLabel: string };
export type ScreenOpenAccountConnections = (options?: { service?: "jira"; connect?: boolean }) => void;
/** Opens or activates a screen tab. With ifAbsent, an existing tab is left alone and the call returns true.
 * With preserveFocus, opens a new tab only in another group and keeps the caller's tab and focus. */
export type ScreenOpenScreen = (id: string, options?: { beside?: boolean; file?: string; ifAbsent?: boolean; preserveFocus?: boolean }) => boolean;
/** Reports the one file this screen works on; null clears it. Accepts an absolute Host path, inside the opened folders or not (outside them, SDK 0.62+). */
export type ScreenSetCurrentFile = (path: string | null) => void;
/** Latest observed revision of the current file. A null revision means the file could not be read. */
export type ScreenFileRevision = Readonly<{ path: string; revision: string | null }>;
/** Reports unsaved changes for this mounted screen, including while its tab is hidden. */
export type ScreenSetUnsaved = (unsaved: boolean, options?: { save?: () => boolean | Promise<boolean> }) => void;
export type ScreenChannel = Readonly<{
  post(message: JsonValue): void;
  subscribe(handler: (message: JsonValue) => void): () => void;
}>;
/**
 * For existing files and folders, scope (SDK 0.59+) chooses a starting location.
 * With SDK 0.61+, "opened" (default) starts at the first favorite or Host places,
 * "host" starts at Host places, and initialPath overrides either. Both browse the
 * same Host roots and stay open when favorites change.
 * With SDK 0.62+, newFile also supports "host" and Host-wide locations.
 * Its default prefers the visible document folder within favorites, then
 * the first favorite. Without a suggestion, choose a folder in the form.
 */
export type ScreenPickPathInput =
  | { kind: "pdf" | "folder" | "document"; scope?: "opened" | "host"; initialPath?: string }
  | { kind: "file"; scope?: "opened" | "host"; initialPath?: string; extensions?: string[] }
  | { kind: "newFile"; scope?: "opened" | "host"; extension: string; defaultName?: string; initialPath?: string; title?: string };
export type ScreenPickedPath<Kind extends ScreenPickPathInput["kind"] = ScreenPickPathInput["kind"]> = { path: string; kind: Kind };
export type ScreenOpenDocumentResult =
  | { status: "opened"; path: string }
  | { status: "refused"; path: string; message: string };
