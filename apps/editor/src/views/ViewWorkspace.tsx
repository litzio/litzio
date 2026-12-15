import { ScreenFrame } from "../components/ui/task-header.tsx";
import { NotificationScope, useNotifications } from "../components/ui/notification-center.tsx";
import { PluginScreenCode, ScreenBoundary } from "./PluginScreenCode.tsx";
import { useCallback, useEffect, useState, useSyncExternalStore, type ComponentProps } from "react";
import { desktopConnection } from "../desktop-connection.ts";
import { hostConnection, type HostClient } from "../host-client.ts";
import { viewRequest, type ViewScreen, type ViewResult } from "./view-api.ts";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { ScreenVisibility } from "./screen-ui.ts";
import { i18n } from "../i18n.ts";
import type { ScreenFileOpen, ScreenFileRevision, ScreenNotificationOpen, ScreenOpenDocumentResult, ScreenOpenScreen } from "@litzio/plugin-sdk";
import { matchesFileAction } from "../../shared/plugin-file-actions.ts";
import type { ScreenNewFileLocation } from "./screen-path-picker.tsx";
import { SCREEN_OPEN_WITHOUT_ACTION } from "./view-page.ts";

/** Plugin manifest screens; definitions are supplied by the active plugin, never saved view files. */
export function ViewWorkspace({ roots = [], id, root, owner, screen, tabTitle = screen.title, fileOpen, notificationOpen, currentFileRevision, onOpenDocument, onOpenScreen, onCurrentFile, onUnsaved, client, newFileLocation, visible, onReveal, onInitialDisplay }: {
  roots?: string[]; visible: boolean; client: HostClient; id: string; root: string; owner: string; screen: ViewScreen;
  tabTitle?: string;
  fileOpen?: ScreenFileOpen;
  currentFileRevision?: ScreenFileRevision;
  notificationOpen?: ScreenNotificationOpen;
  newFileLocation?: ScreenNewFileLocation;
  onOpenDocument?(path: string, signal: AbortSignal): Promise<ScreenOpenDocumentResult>;
  onOpenScreen: ScreenOpenScreen;
  onReveal(id: string): void;
  onInitialDisplay(id: string): void;
  onCurrentFile?(path: string | null): void;
  onUnsaved: NonNullable<ComponentProps<typeof PluginScreenCode>["onUnsaved"]>;
}) {
  useSyncExternalStore(hostConnection.subscribe, hostConnection.snapshot, hostConnection.snapshot);
  const current = hostConnection.getScreenClient() === client;
  const canReadCatalog = current && hostConnection.get().state === "connected";
  const [catalogClient, setCatalogClient] = useState<HostClient>();
  const [catalog, setCatalog] = useState<ViewResult>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!current) { setCatalog(undefined); setProblem(""); }
    if (!canReadCatalog) return;
    const controller = new AbortController();
    let observed: ViewScreen | undefined;
    let request = 0;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const currentRequest = ++request;
      void viewRequest(client, { action: "screens" }, controller.signal).then(catalog => {
        if (controller.signal.aborted || currentRequest !== request) return;
        setCatalogClient(client); setCatalog(catalog); setProblem("");
        observed = catalog.screens?.find(s => s.plugin === owner && s.id === screen.id);
      }).catch(() => { if (!controller.signal.aborted && currentRequest === request) setProblem(i18n.t("Unavailable")); });
    };
    // Observe explicit Host reload/disable, including changes made by CLI/assistant.
    // This never watches files or triggers a reload, and does not transfer source on each check.
    const observe = async () => {
      try {
        const next = await viewRequest(client, { action: "screens", screenCode: false }, controller.signal);
        const nextScreen = next.screens?.find(s => s.plugin === owner && s.id === screen.id);
        if (!controller.signal.aborted && (nextScreen?.codeRevision !== observed?.codeRevision || nextScreen?.activation !== observed?.activation)) {
          if (!nextScreen) setCatalog(undefined);
          refresh();
        }
      } catch { /* Connection registry owns availability; keep retrying only this connection. */ }
      if (!controller.signal.aborted) timer = setTimeout(observe, 2000);
    };
    refresh(); window.addEventListener("plugins-changed", refresh);
    if (screen.entry) timer = setTimeout(observe, 2000);
    return () => { controller.abort(); clearTimeout(timer); window.removeEventListener("plugins-changed", refresh); };
  }, [client, owner, current, canReadCatalog, screen.id]);
  const contribution = catalogClient === client ? catalog?.screens?.find(s => s.plugin === owner && s.id === screen.id) : undefined;
  const keepOnProbeFailure = desktopConnection.get().version?.screenInstanceGuard === true;
  const active = current && !!contribution && (canReadCatalog || keepOnProbeFailure);
  const loading = canReadCatalog && !problem && (catalogClient !== client || !!contribution?.activation);
  const code = active ? contribution?.code : undefined;
  const finishDisplay = useCallback(() => onInitialDisplay(id), [id, onInitialDisplay]);
  useEffect(() => {
    if (!code && !loading) finishDisplay();
  }, [code, loading, finishDisplay]);
  useNotifications(code && problem ? [{
    id: `plugin-screen-refresh:${id}`, context: tabTitle, message: problem, severity: "error",
  }] : []);
  const selection = fileOpen && (fileOpen.actionId === SCREEN_OPEN_WITHOUT_ACTION || contribution?.fileActions?.some(action =>
    action.id === fileOpen.actionId && matchesFileAction(action, fileOpen.path))) ? fileOpen : undefined;
  return <div className="view-workspace task-surface" data-testid="view-workspace">
    <ScreenFrame title={screen.title}>
      <ScreenBoundary resetKey={code ? `code:${contribution?.codeRevision}` : "unavailable"}>
        {code ? <ScreenVisibility.Provider value={visible}>
          <NotificationScope value={{ name: tabTitle, plugin: owner, openScreen: () => onReveal(id), reveal: action => action() }}>
            <PluginScreenCode key={`local:${owner}:${screen.id}:${contribution?.codeRevision}`} code={code} codeRevision={contribution?.codeRevision} owner={owner}
              client={client} roots={roots} fileOpen={selection} notificationOpen={notificationOpen} currentFileRevision={currentFileRevision} onOpen={onOpenDocument}
              onOpenScreen={onOpenScreen} onCurrentFile={onCurrentFile} onUnsaved={onUnsaved} newFileLocation={newFileLocation} onInitialDisplay={finishDisplay} />
          </NotificationScope>
        </ScreenVisibility.Provider> :
          <InPlaceStatus tone={problem ? "error" : "info"}>{problem || i18n.t(loading ? "Loading" : "Unavailable")}</InPlaceStatus>}
      </ScreenBoundary>
    </ScreenFrame></div>;
}
