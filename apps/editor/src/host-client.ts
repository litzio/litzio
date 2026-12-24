import { DAEMON_INSTANCE_HEADER, DAEMON_PROTOCOL } from "../shared/daemon-version.ts";
import { createHostClient, HostConnectionChangedError, type HostClient } from "./host-transport.ts";
export { createHostClient, HostConnectionChangedError, type HostClient } from "./host-transport.ts";

class HostProtocolMismatch extends Error {}
export type HostRuntime = {
  client: HostClient;
  state: "connecting" | "connected" | "disconnected";
  warning?: string;
  reason?: string;
  failure?: "protocol-mismatch" | "unreachable";
  identity?: { runAs: string };
  capabilities?: { fileDeletion: "trash" | "permanent" | "unavailable"; pluginSdkVersion?: string };
};
/** One observed connection; requests and sessions keep their captured immutable client. */
export function createHostConnection(client = createHostClient("/")) {
  const listeners = new Set<() => void>();
  let revision = 0;
  const notify = () => { revision++; for (const listener of listeners) listener(); };
  const runtime: HostRuntime = { client, state: "connecting" };
  // Screen lifetime follows the verified instance. HTTP observations can fail while it is still alive.
  let late = false;
  let screenConnection: { client: HostClient; instanceId: string; active: boolean; guardInstance: boolean } | undefined;
  // A legacy screen cannot safely send writes to an unverified instance, even during the grace period.
  const activeScreenClient = () => screenConnection?.active &&
    (screenConnection.guardInstance || (!late && runtime.state !== "disconnected")) ? screenConnection.client : undefined;
  const endScreenConnection = () => {
    if (!screenConnection?.active) return;
    screenConnection.active = false;
    notify();
  };
  let productVersion: string | undefined;
  let attempt: object;
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    snapshot: () => revision,
    get: () => runtime,
    getScreenClient: () => typeof window !== "undefined" && window.litzioDesktop ? activeScreenClient() : runtime.client,
    screenScope(client: HostClient): string | undefined {
      if (typeof window !== "undefined" && window.litzioDesktop) {
        if (screenConnection?.active && screenConnection.client === client) return JSON.stringify([client.url("/"), screenConnection.instanceId]);
      } else if (client === runtime.client) return JSON.stringify([client.url("/")]);
    },
    endScreenConnection,
    bindScreenConnection(instanceId: string, guardInstance: boolean) {
      const { client } = runtime;
      if (screenConnection?.instanceId === instanceId && screenConnection.client.url("/") === client.url("/")) {
        screenConnection.active = true;
        return;
      }
      const bound: HostClient = {
        url: client.url,
        get crossOrigin() { return client.crossOrigin; },
        assertCurrent() {
          if (activeScreenClient() !== bound) throw new HostConnectionChangedError();
          client.assertCurrent();
        },
        async request(path, init) {
          bound.assertCurrent();
          if (!guardInstance) return client.request(path, init);
          const headers = new Headers(init?.headers);
          headers.set(DAEMON_INSTANCE_HEADER, instanceId);
          return client.request(path, { ...init, headers });
        },
      };
      screenConnection = { client: bound, instanceId, guardInstance, active: true };
    },
    disconnect(reason?: string) {
      late = false;
      attempt = {}; // Invalidate probes still waiting for Desktop's first verified address.
      runtime.state = "disconnected";
      runtime.failure = "unreachable";
      runtime.reason = reason;
      runtime.identity = runtime.capabilities = runtime.warning = undefined;
      notify();
    },
    async connect(version?: string, background = false): Promise<void> {
      productVersion = version ?? productVersion;
      const expectedProduct = productVersion;
      const current = attempt = {};
      const client = runtime.client;
      if (!background) {
        late = false;
        runtime.state = "connecting";
        notify();
      }
      let warning: string | undefined;
      let signal: AbortSignal | undefined;
      try {
        const request = (path: string, headers?: HeadersInit) => {
          signal = AbortSignal.timeout(5000);
          return client.request(path, { headers, redirect: "error", signal });
        };
        if (expectedProduct !== undefined) {
          const health = await request("/daemon/health", { "X-Litzio-Protocol": DAEMON_PROTOCOL });
          if (health.status === 409) throw new HostProtocolMismatch("Host protocol mismatch.");
          if (!health.ok) throw new Error(`HTTP ${health.status}`);
          const body = await health.json();
          if (body.protocolVersion !== DAEMON_PROTOCOL) throw new HostProtocolMismatch("Host protocol mismatch.");
          if (typeof body.productVersion !== "string") throw new Error("Invalid health response.");
          if (attempt !== current) return;
          if (screenConnection?.active && typeof body.instanceId === "string" && body.instanceId !== screenConnection.instanceId) {
            endScreenConnection();
            throw new Error("Daemon identity changed.");
          }
          if (body.productVersion !== expectedProduct) warning = `Host product ${body.productVersion}, client ${expectedProduct}`;
        }
        const response = await request("/api/host-capabilities");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = await response.json();
        if (attempt !== current) return;
        late = false;
        runtime.capabilities = {
          fileDeletion: body.fileDeletion === "trash" || body.fileDeletion === "permanent" ? body.fileDeletion : "unavailable",
          ...(typeof body.pluginSdkVersion === "string" && body.pluginSdkVersion.trim() ? { pluginSdkVersion: body.pluginSdkVersion } : {}),
        };
        runtime.identity = typeof body.identity?.runAs === "string" && body.identity.runAs.trim() ? { runAs: body.identity.runAs } : undefined;
        runtime.warning = warning;
        runtime.failure = undefined;
        runtime.reason = undefined;
        runtime.state = "connected";
      } catch (error) { if (attempt === current) {
        const timeout = error instanceof Error && (error.name === "TimeoutError" ||
          (error.name === "AbortError" && signal?.aborted));
        if (background && runtime.state === "connected" && timeout && !late) {
          late = true;
          if (screenConnection && !screenConnection.guardInstance) notify();
          if (typeof window !== "undefined") void window.litzioDesktop?.reportLateHealth?.().catch(() => {});
          return;
        }
        late = false;
        runtime.state = "disconnected";
        runtime.warning = undefined;
        runtime.capabilities = undefined;
        runtime.identity = undefined;
        runtime.failure = error instanceof HostProtocolMismatch ? "protocol-mismatch" : "unreachable";
        runtime.reason = error instanceof Error ? error.message : String(error);
        if (error instanceof HostProtocolMismatch) endScreenConnection();
      } }
      if (attempt === current) notify();
    },
  };
}
export let hostConnection = createHostConnection();
/** Inject the same single-connection contract before mounting browser fixtures. */
export function setHostConnection(connection: ReturnType<typeof createHostConnection>): void { hostConnection = connection; }

/** Document and file tabs survive a reconnect to the same address. Screens also require their instance. */
export function sameHostAddress(a: HostClient | undefined, b: HostClient): boolean {
  return a?.url("/") === b.url("/");
}

let release: ((client: HostClient) => void) | undefined;
export const desktopReady = typeof window !== "undefined" && window.litzioDesktop
  ? new Promise<HostClient>(resolve => { release = resolve; }) : Promise.resolve(createHostClient("/"));
// Local startup waits for Desktop's verified address.

let connectedLocal: HostClient | undefined;
export const waitingForDesktopHost = () => !!release && !connectedLocal;
/** A session/receipt keeps its connection. A changed origin invalidates follow-ups. */
function bindLocalConnection(): HostClient {
  const binding = connectedLocal ? Promise.resolve(connectedLocal) : desktopReady;
  let address = connectedLocal;
  void binding.then(client => { address = client; });
  const assertCurrent = () => {
    if (address && connectedLocal && !sameHostAddress(address, connectedLocal)) throw new HostConnectionChangedError();
  };
  return {
    assertCurrent,
    url: path => (address ?? createHostClient("/")).url(path),
    get crossOrigin() { return address?.crossOrigin; },
    async request(path, init) {
      const client = await binding;
      assertCurrent();
      return client.request(path, init);
    },
  };
}
hostConnection.get().client = bindLocalConnection();
export function setDesktopHost(origin: string, instanceId?: string, guardInstance = false): void {
  connectedLocal = createHostClient(origin);
  release?.(connectedLocal);
  hostConnection.get().client = bindLocalConnection();
  if (instanceId !== undefined) hostConnection.bindScreenConnection(instanceId, guardInstance);
  void hostConnection.connect();
}
export const getHostClient = (): HostClient => hostConnection.get().client;


/** Observe the local connection using reads only; never replay writes or control daemons. */
export function monitorDesktopHost(productVersion: string, interval = 5000) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const connection = hostConnection;
  const check = async () => {
    await connection.connect(productVersion, true);
    if (!stopped) timer = setTimeout(check, interval);
  };
  void check();
  return () => { stopped = true; clearTimeout(timer); };
}
