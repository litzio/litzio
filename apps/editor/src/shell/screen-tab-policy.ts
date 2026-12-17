import { matchesFileAction } from "../../shared/plugin-file-actions.ts";
import type { ScreenRefusal } from "../../shared/screen-check.ts";
import type { HostClient } from "../host-client.ts";
import type { ViewScreen } from "../views/view-api.ts";
import { SCREEN_OPEN_WITHOUT_ACTION, type ViewTab } from "../views/view-page.ts";

type OpenedScreen = Pick<ViewTab, "client" | "screen" | "fileOpen">;

/** The catalog still offers the screen, and the action that opened the file still accepts its path. */
function declaresFileOpen(screens: readonly ViewScreen[], { screen: opened, fileOpen }: OpenedScreen): boolean {
  return screens.some(screen => screen.plugin === opened?.plugin && screen.id === opened.id &&
    (fileOpen?.actionId === SCREEN_OPEN_WITHOUT_ACTION ||
      screen.fileActions?.some(action => action.id === fileOpen?.actionId && matchesFileAction(action, fileOpen.path))));
}

/**
 * Drops the file request of tabs whose Host connection or declaration is gone. The tabs themselves stay.
 * `screens` is undefined until the catalog arrives, which says nothing about a declaration.
 * Returns `tabs` itself when nothing changes.
 */
export function retainFileOpens<T extends OpenedScreen>(
  tabs: T[], screens: readonly ViewScreen[] | undefined, client: HostClient | undefined,
): T[] {
  const next = tabs.map(tab => tab.fileOpen && (tab.client !== client || screens && !declaresFileOpen(screens, tab))
    ? { ...tab, fileOpen: undefined } : tab);
  return next.some((tab, index) => tab !== tabs[index]) ? next : tabs;
}

/** The answer to a screen check whose tab closed or moved away before the check finished. */
export function screenCheckRefusal(
  checking: { tab: string; client: HostClient } | undefined, tabs: readonly Pick<ViewTab, "id" | "client">[],
): ScreenRefusal | undefined {
  if (!checking || tabs.some(tab => tab.id === checking.tab && tab.client === checking.client)) return undefined;
  return { code: "window_refused", error: "The screen tab was closed or moved." };
}
