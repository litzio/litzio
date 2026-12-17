import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { HostClient } from "../host-client.ts";
import type { PendingScreenCheck } from "../views/screen-diagnostics.ts";
import type { ViewScreen } from "../views/view-api.ts";
import type { ViewTab } from "../views/view-page.ts";
import type { ScreenCatalog } from "../views/view-screens.ts";
import { retainFileOpens, screenCheckRefusal } from "./screen-tab-policy.ts";

export type CheckingScreen = { tab: string; client: HostClient; check: PendingScreenCheck };

/** Keeps the window's screen tabs in step with the Host catalog, a pending screen check and open requests. App owns the state. */
export function useScreenTabSync({ viewTabs, setViewTabs, checking, catalog, client, openScreen }: {
  viewTabs: ViewTab[];
  setViewTabs: Dispatch<SetStateAction<ViewTab[]>>;
  checking: CheckingScreen | undefined;
  /** Undefined until the current connection's catalog arrives. */
  catalog: ScreenCatalog | undefined;
  client: HostClient | undefined;
  openScreen(screen: ViewScreen): void;
}): void {
  const open = useRef(openScreen);
  open.current = openScreen;
  useEffect(() => {
    const refusal = screenCheckRefusal(checking, viewTabs);
    if (refusal) checking?.check.finish(refusal);
  }, [checking, viewTabs]);
  useEffect(() => {
    setViewTabs(previous => retainFileOpens(previous, catalog?.screens, client));
  }, [catalog, client, setViewTabs]);
  useEffect(() => {
    const receive = (event: Event) => open.current((event as CustomEvent<ViewScreen>).detail);
    window.addEventListener("open-plugin-screen", receive);
    return () => window.removeEventListener("open-plugin-screen", receive);
  }, []);
}
