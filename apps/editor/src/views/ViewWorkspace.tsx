import { PanelScroll } from "../components/ui/scrollbar.tsx";
import type { ScreenCatalog } from "./view-screens.ts";
import { captureScreen } from "./screen-capture.ts";
import { ScreenDiagnostics, type PendingScreenCheck } from "./screen-diagnostics.ts";
import { ScreenFrame } from "../components/ui/task-header.tsx";
import { NotificationScope, useNotifications } from "../components/ui/notification-center.tsx";
import { PluginScreenCode, ScreenBoundary, ScreenLoading } from "./PluginScreenCode.tsx";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { desktopConnection } from "../desktop-connection.ts";
import { hostConnection, type HostClient } from "../host-client.ts";
import { viewRequest, type ViewScreen, type ViewResult } from "./view-api.ts";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { ScreenVisibility } from "./screen-ui.ts";
import { i18n } from "../i18n.ts";
import type { ScreenFileOpen, ScreenFileRevision, ScreenNotificationOpen, ScreenOpenDocumentResult, ScreenOpenScreen } from "@litzio/plugin-sdk";
import { matchesFileAction } from "../../shared/plugin-file-actions.ts";
import { SCREEN_OPEN_WITHOUT_ACTION } from "./view-page.ts";

/** Plugin manifest screens; definitions are supplied by the active plugin, never saved view files. */
export function ViewWorkspace({ windowScreens, check, roots = [], id, root, owner, screen, tabTitle = screen.title, fileOpen, notificationOpen, currentFileRevision, onOpenDocument, onOpenScreen, onOpenAccountConnections, onCurrentFile, onUnsaved, client, newFileDirectory, visible, onReveal, onInitialDisplay }: {
  windowScreens?: ScreenCatalog;
  check?: PendingScreenCheck;
  roots?: string[]; visible: boolean; client: HostClient; id: string; root: string; owner: string; screen: ViewScreen;
  tabTitle?: string;
  fileOpen?: ScreenFileOpen;
  currentFileRevision?: ScreenFileRevision;
  notificationOpen?: ScreenNotificationOpen;
  newFileDirectory?: string;
  onOpenDocument?(path: string, signal: AbortSignal): Promise<ScreenOpenDocumentResult>;
  onOpenScreen: ScreenOpenScreen;
  onOpenAccountConnections?: ComponentProps<typeof PluginScreenCode>["onOpenAccountConnections"];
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
  const refreshScreen = useRef<(screens?: ViewScreen[]) => void>(undefined);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!current) { setCatalog(undefined); setProblem(""); }
    if (!canReadCatalog) return;
    // Compare against the requested revision while code is in flight, then the one returned.
    let observed: ViewScreen | undefined = screen;
    let pending: AbortController | undefined;
    const find = (screens: ViewScreen[]) => screens.find(s => s.plugin === owner && s.id === screen.id);
    const refresh = () => {
      pending?.abort();
      const request = new AbortController();
      pending = request;
      void viewRequest(client, { action: "screens" }, request.signal).then(result => {
        if (request.signal.aborted) return;
        pending = undefined;
        observed = find(result.screens ?? []);
        setCatalogClient(client); setCatalog(result); setProblem("");
      }).catch(() => {
        if (request.signal.aborted) return;
        pending = undefined;
        observed = undefined;
        setProblem(i18n.t("Unavailable"));
      });
    };
    refreshScreen.current = screens => {
      if (!screens) { if (!pending) refresh(); return; }
      const next = find(screens);
      if (!next) {
        pending?.abort();
        pending = undefined;
        observed = undefined;
        setCatalogClient(client); setCatalog(undefined); setProblem("");
      } else if (!observed || next.codeRevision !== observed.codeRevision || next.activation !== observed.activation) {
        observed = next;
        refresh();
      }
    };
    refresh();
    if (!screen.entry) window.addEventListener("plugins-changed", refresh);
    return () => {
      refreshScreen.current = undefined;
      pending?.abort();
      window.removeEventListener("plugins-changed", refresh);
    };
  }, [client, owner, current, canReadCatalog, screen.id, screen.entry]);
  useEffect(() => {
    // A failed window poll has no observation. Only a successful list can retire a screen.
    if (!screen.entry || !windowScreens) return;
    // Code can fail or return a different revision even when the next window list is identical.
    const observe = () => refreshScreen.current?.(windowScreens.screens);
    observe();
    windowScreens.onRepeat.add(observe);
    return () => { windowScreens.onRepeat.delete(observe); };
  }, [windowScreens, screen.entry]);
  const contribution = catalogClient === client ? catalog?.screens?.find(s => s.plugin === owner && s.id === screen.id) : undefined;
  const keepOnProbeFailure = desktopConnection.get().version?.screenInstanceGuard === true;
  const active = current && !!contribution && (canReadCatalog || keepOnProbeFailure);
  const loading = canReadCatalog && !problem && (catalogClient !== client || !!contribution?.activation);
  const code = active ? contribution?.code : undefined;
  const revision = code && contribution?.codeRevision;
  const workspace = useRef<HTMLDivElement>(null);
  const diagnostics = useMemo(() => new ScreenDiagnostics(), [revision, client]);
  useEffect(() => {
    if (!check) return;
    if (check.request.revision === revision) {
      if (!check.request.capture) return diagnostics.observe(check);
      const controller = new AbortController();
      const stop = diagnostics.observe({ ...check, async finish(reply) {
        if (!("settled" in reply)) return check.finish(reply);
        const capture = await captureScreen(workspace.current, controller.signal);
        if (!controller.signal.aborted) check.finish({ ...reply, capture });
      } });
      return () => { controller.abort(); stop(); };
    }
    // A new tab is already loading. An existing tab must refresh immediately.
    if (catalogClient === client) refreshScreen.current?.();
    const timer = setTimeout(() => check.finish({ code: "screen_unavailable", error: "The requested screen revision did not load." }),
      Math.max(0, check.deadline - performance.now()));
    return () => clearTimeout(timer);
  }, [check, revision, diagnostics, catalogClient, client]);
  const finishDisplay = useCallback(() => onInitialDisplay(id), [id, onInitialDisplay]);
  useEffect(() => {
    if (!code && !loading) finishDisplay();
  }, [code, loading, finishDisplay]);
  useNotifications(code && problem ? [{
    id: `plugin-screen-refresh:${id}`, context: tabTitle, message: problem, severity: "error",
  }] : []);
  const selection = fileOpen && (fileOpen.actionId === SCREEN_OPEN_WITHOUT_ACTION || contribution?.fileActions?.some(action =>
    action.id === fileOpen.actionId && matchesFileAction(action, fileOpen.path))) ? fileOpen : undefined;
  return <PanelScroll viewport={<div ref={workspace} className="view-workspace task-surface" data-testid="view-workspace" />}>
    <ScreenFrame title={screen.title}>
      <ScreenBoundary onError={diagnostics.renderedError} resetKey={code ? `code:${contribution?.codeRevision}` : "unavailable"}>
        {code ? <ScreenVisibility.Provider value={visible}>
          <NotificationScope value={{ name: tabTitle, plugin: owner, openScreen: () => onReveal(id), reveal: action => action() }}>
            <PluginScreenCode diagnostics={diagnostics} key={`local:${owner}:${screen.id}:${contribution?.codeRevision}`} code={code} codeRevision={contribution?.codeRevision} owner={owner}
              client={client} roots={roots} fileOpen={selection} notificationOpen={notificationOpen} currentFileRevision={currentFileRevision} onOpen={onOpenDocument}
              onOpenAccountConnections={onOpenAccountConnections} onOpenScreen={onOpenScreen} onCurrentFile={onCurrentFile} onUnsaved={onUnsaved} newFileDirectory={newFileDirectory} onInitialDisplay={finishDisplay} />
          </NotificationScope>
        </ScreenVisibility.Provider> :
          loading ? <ScreenLoading fileOpen={fileOpen} /> :
          <InPlaceStatus tone={problem ? "error" : "info"}>{problem || i18n.t("Unavailable")}</InPlaceStatus>}
      </ScreenBoundary>
    </ScreenFrame></PanelScroll>;
}
