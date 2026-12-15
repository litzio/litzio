import { captureScreen } from "./screen-capture.ts";
import { ScreenDiagnostics, type PendingScreenCheck } from "./screen-diagnostics.ts";
import { ScreenFrame } from "../components/ui/task-header.tsx";
import { NotificationScope, useNotifications } from "../components/ui/notification-center.tsx";
import { PluginScreenCode, ScreenBoundary } from "./PluginScreenCode.tsx";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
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
export function ViewWorkspace({ check, roots = [], id, root, owner, screen, tabTitle = screen.title, fileOpen, notificationOpen, currentFileRevision, onOpenDocument, onOpenScreen, onCurrentFile, onUnsaved, client, newFileLocation, visible, onReveal, onInitialDisplay }: {
  check?: PendingScreenCheck;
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
  const refreshScreen = useRef<() => void>(undefined);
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
    let observation = 0;
    const observe = async () => {
      // A visibility change supersedes both the timer and any in-flight observation.
      clearTimeout(timer);
      const currentObservation = ++observation;
      if (document.visibilityState !== "visible") return;
      try {
        const next = await viewRequest(client, { action: "screens", screenCode: false }, controller.signal);
        if (currentObservation !== observation) return;
        const nextScreen = next.screens?.find(s => s.plugin === owner && s.id === screen.id);
        if (!controller.signal.aborted && (nextScreen?.codeRevision !== observed?.codeRevision || nextScreen?.activation !== observed?.activation)) {
          if (!nextScreen) setCatalog(undefined);
          refresh();
        }
      } catch { /* Connection registry owns availability; keep retrying only this connection. */ }
      if (!controller.signal.aborted && currentObservation === observation) timer = setTimeout(observe, 2000);
    };
    refreshScreen.current = refresh;
    refresh(); window.addEventListener("plugins-changed", refresh);
    if (screen.entry) {
      document.addEventListener("visibilitychange", observe, { signal: controller.signal });
      if (document.visibilityState === "visible") timer = setTimeout(observe, 2000);
    }
    return () => { refreshScreen.current = undefined; controller.abort(); clearTimeout(timer); window.removeEventListener("plugins-changed", refresh); };
  }, [client, owner, current, canReadCatalog, screen.id]);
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
  return <div ref={workspace} className="view-workspace task-surface" data-testid="view-workspace">
    <ScreenFrame title={screen.title}>
      <ScreenBoundary onError={diagnostics.renderedError} resetKey={code ? `code:${contribution?.codeRevision}` : "unavailable"}>
        {code ? <ScreenVisibility.Provider value={visible}>
          <NotificationScope value={{ name: tabTitle, plugin: owner, openScreen: () => onReveal(id), reveal: action => action() }}>
            <PluginScreenCode diagnostics={diagnostics} key={`local:${owner}:${screen.id}:${contribution?.codeRevision}`} code={code} codeRevision={contribution?.codeRevision} owner={owner}
              client={client} roots={roots} fileOpen={selection} notificationOpen={notificationOpen} currentFileRevision={currentFileRevision} onOpen={onOpenDocument}
              onOpenScreen={onOpenScreen} onCurrentFile={onCurrentFile} onUnsaved={onUnsaved} newFileLocation={newFileLocation} onInitialDisplay={finishDisplay} />
          </NotificationScope>
        </ScreenVisibility.Provider> :
          <InPlaceStatus tone={problem ? "error" : "info"}>{problem || i18n.t(loading ? "Loading" : "Unavailable")}</InPlaceStatus>}
      </ScreenBoundary>
    </ScreenFrame></div>;
}
