import type { ScreenFileOpen, ScreenFileRevision, ScreenNotificationOpen } from "@litzio/plugin-sdk";
import { screenTabId, type ViewScreen } from "./view-api.ts";

export type ScreenFileTarget = Pick<ScreenFileOpen, "actionId" | "path">;
export type ScreenTarget = { plugin: string; screenId: string; file?: ScreenFileTarget };

export function screenTarget(screen: Pick<ViewScreen, "plugin" | "id">, file?: ScreenFileTarget): ScreenTarget {
  return { plugin: screen.plugin, screenId: screen.id, file: file && { path: file.path, actionId: file.actionId } };
}

/** Host paths determine file identity, even when the transient handoff is discarded. */
export function screenTargetKey({ plugin, screenId, file }: ScreenTarget): string {
  return file ? JSON.stringify([plugin, screenId, file.path]) : screenTabId({ plugin, id: screenId });
}

export type ViewTab={id:string;client:import("../host-client.ts").HostClient;root:string;pdf?:string;html?:string;label?:string;screen?:ViewScreen;fileOpen?:ScreenFileOpen;notificationOpen?:ScreenNotificationOpen;
  fileTarget?: ScreenFileTarget;
  /** The one file this screen tab works on (screen `setCurrentFile`, initially the file action path); the assistant reads it while the tab is active. */
  currentFile?:string;
  currentFileRevision?: ScreenFileRevision;
};
export type ScreenTab = ViewTab & { screen: NonNullable<ViewTab["screen"]> };

export function withScreenCurrentFile<T extends ViewTab>(tab: T, currentFile?: string): T {
  return tab.currentFile === currentFile ? tab : { ...tab, currentFile, currentFileRevision: undefined };
}
