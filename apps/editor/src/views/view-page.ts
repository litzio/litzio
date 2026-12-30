import type { ScreenFileOpen, ScreenFileRevision, ScreenNotificationOpen } from "@litzio/plugin-sdk";
import { screenTabId, type ViewScreen } from "./view-api.ts";

export type ScreenFileTarget = Pick<ScreenFileOpen, "actionId" | "path">;
export type ScreenTarget = { plugin: string; screenId: string; file?: ScreenFileTarget };
// Manifest action IDs are nonempty. The same string field survives the detached tab handoff.
export const SCREEN_OPEN_WITHOUT_ACTION = "";

export function screenTarget(screen: Pick<ViewScreen, "plugin" | "id">, file?: ScreenFileTarget): ScreenTarget {
  return { plugin: screen.plugin, screenId: screen.id, file: file && { path: file.path, actionId: file.actionId } };
}

/** Host paths determine file identity, even when the transient handoff is discarded. */
export function screenTargetKey({ plugin, screenId, file }: ScreenTarget): string {
  return file ? JSON.stringify([plugin, screenId, file.path]) : screenTabId({ plugin, id: screenId });
}

export function findScreenTab<T extends { screen?: Pick<ViewScreen, "plugin" | "id">; fileTarget?: ScreenFileTarget }>(
  tabs: readonly T[], target: ScreenTarget,
): T | undefined {
  return tabs.find(tab => tab.screen?.plugin === target.plugin && tab.screen.id === target.screenId &&
    tab.fileTarget?.path === target.file?.path);
}

export function screenFileTabTitle(screen: Pick<ViewScreen, "id" | "title">, fileName: string): string {
  return screen.id === "main" ? fileName : `${screen.title} · ${fileName}`;
}

export type ViewTab={id:string;client:import("../host-client.ts").HostClient;root:string;pdf?:string;series?:{generation?:number;path:string;initial:import("../timeseries/api.ts").Info | import("../timeseries/api.ts").Preview};html?:string;label?:string;screen?:ViewScreen;fileOpen?:ScreenFileOpen;notificationOpen?:ScreenNotificationOpen;
  fileTarget?: ScreenFileTarget;
  /** `opener` is the tab whose page opened this one. */
  web?: { initial: string; deferred?: boolean; opener?: string; page?: import("../../shared/web-tab.ts").WebPage };
  /** The one file this screen tab works on (screen `setCurrentFile`, initially the entry path); the assistant reads it while the tab is active. */
  currentFile?:string;
  currentFileRevision?: ScreenFileRevision;
};
export type ScreenTab = ViewTab & { screen: NonNullable<ViewTab["screen"]> };

export function withScreenCurrentFile<T extends ViewTab>(tab: T, currentFile?: string): T {
  return tab.currentFile === currentFile ? tab : { ...tab, currentFile, currentFileRevision: undefined };
}
