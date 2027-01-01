/**
 * What the Desktop Host (apps/desktop) exposes to the Editor through its preload script, as
 * `window.litzioDesktop`. The browser Editor has no bridge; Desktop-only UI appears only with it.
 * Nothing here reads or writes documents: those keep the Host requests every interface uses.
 */

/** Stable receives only full releases; Beta receives Beta and full releases. */
export type ReleaseChannel = "stable" | "beta";
export type LoginMode = "off" | "tray" | "window";

/** An update the channel offers: newer than the installed version. */
export type OfferedUpdate = {
  version: string;
  /** A Beta (semver prerelease) version. */
  prerelease: boolean;
};

/**
 * Where updating stands. Every phase comes from the updater's own results and events;
 * progress is the updater's download progress.
 */
export type UpdateState =
  | { phase: "idle" }
  /** `update` is a version whose download failed, while the check before its next download runs. */
  | { phase: "checking"; update?: OfferedUpdate }
  /** The repository has published no full release; Beta checks remain available. */
  | { phase: "no-stable-release" }
  /** Nothing newer in the channel. `latest` is the channel's newest version when it is known. */
  | { phase: "up-to-date"; latest?: string }
  /** An offered version downloads without asking. `retry` when an earlier download failed. */
  | ({ phase: "downloading"; percent: number; transferred: number; total: number; retry?: true } & OfferedUpdate)
  /** Downloaded and verified (checksum, and the publisher signature when the build requires it). */
  | ({ phase: "downloaded" } & OfferedUpdate)
  /** The Editor allowed the restart; the window is closing for the installer. */
  | ({ phase: "installing" } & OfferedUpdate)
  /** `update` is a version whose download failed; it can be downloaded again. */
  | { phase: "error"; message: string; during: "check" | "download"; update?: OfferedUpdate };

export type InstalledChanges = { version: string; markdown: string; url: string; automatic: boolean };

export type DesktopInfo = {
  version: string;
  channel: ReleaseChannel;
  /** False in a development run, which has no installed update configuration. */
  updatesSupported: boolean;
  update: UpdateState;
};

/** The Editor's answer when an update asks to restart: never yes with unsaved work. */
export type RestartCheck = { ok: true } | { ok: false; reason: string };

export type CliIntegrationState = {
  status: "off" | "installed" | "broken";
  /** A foreign PATH command or file; never overwritten. */
  conflict?: string;
  /** Integration is available only in a packaged Windows application. */
  unsupported?: boolean;
};

/** A failed discovery or launch crosses Electron IPC as data, preserving the recovery step. */
export type DaemonFailure = { kind: "blocked" | "unconfirmed" | "other"; problem: string };
export type HostConnection = { url: string; instanceId: string; productVersion: string; desktopVersion: string; screenInstanceGuard?: true };

export type ScreenBounds = { x: number; y: number; width: number; height: number };

/**
 * The Windows user signed in to this app, from the domain's directory. Fields without a value are absent.
 * Shown in the primary window only: never sent to a Host or the Assistant, and never stored.
 */
export type SignedInUser = {
  /** `DOMAIN\user`, the form a Host reports as its run-as account. */
  account: string;
  name?: string;
  department?: string;
  title?: string;
  email?: string;
  /** Letters for the user button: from the given name (or the full name's initials), and from the surname. */
  initials?: { name?: string; surname?: string };
};

export type ExplorerRequest = string | { plugin: string; actionId: string; path: string };

export type DesktopBridge = {
  jira?: {
    login(baseUrl: string): Promise<{ baseUrl: string; accountName: string } | undefined>;
    issue(input: { baseUrl: string; name: string; expirationDuration: number; revision: string | null }): Promise<import("./account-connections.ts").AccountConnection | undefined>;
    cancel(): void;
  };
  web?: import("./web-tab.ts").WebBridge;
  capturePluginScreen?(bounds: ScreenBounds): Promise<import("./screen-check.ts").ScreenImage>;
  resetPlan?(): Promise<import("./app-reset.ts").AppResetPlan>;
  resetApp?(removeFolders: boolean, revision: string): Promise<RestartCheck>;
  /** Synchronize all-tab close protection with the native Windows session-end query. No content. */
  reportPendingWork(pending: boolean): void;
  hostConnection(): Promise<HostConnection | DaemonFailure>;
  startup(): Promise<{ document?: string; samples?: { ko: string; en: string }; sampleProblem?: "unavailable"; changes?: InstalledChanges }>;
  /** The primary Editor has settled startup navigation, including any recovery precedence. */
  changesHandled(): Promise<void>;
  openInBrowser(): Promise<void>;
  daemonInfo(): Promise<{ state: "running" | "unreachable"; url: string; productVersion: string; protocolVersion: string; launcher: "desktop" | "cli-start" | "cli-run"; pid: number; startedAt: string; daemonHome: string; executable: string; log?: string; roots: readonly string[]; nonLoopback: boolean }>;
  stopDaemon(): Promise<boolean>;
  reportLateHealth?(): Promise<void>;
  checkDaemon(): Promise<void | (DaemonFailure & { ended: boolean })>;
  onReopen(listener: () => void): () => void;
  /** Folder paths and named plugin file requests share one queue. Leave an unready file at the front. */
  nextExplorerRequest?(filesReady: boolean): Promise<ExplorerRequest | undefined>;
  onExplorerRequest?(listener: () => void): () => void;
  daemonRestartTarget(): Promise<string | DaemonFailure | undefined>;
  reconnectDaemon(restartInstance?: string): Promise<HostConnection | DaemonFailure>;
  /** Explicit OS actions. Main validates the individual target for each call. */
  openFolderInExplorer(folder: string): Promise<void>;
  showFileInExplorer(file: string): Promise<void>;
  /** The path of a file the user dropped, or an empty string when it is not on disk. Nothing is read. */
  pathForFile?(file: File): string;
  /** Main chooses and creates the app's log directory; no renderer-supplied path. */
  openLogFolder(): Promise<void>;
  /** Open the connected local Host's plugin source folder in the OS. */
  openPluginFolder(): Promise<void>;
  providerSessionLog(id: string, provider: import("./assistant.ts").AiProvider, action: "open" | "reveal"): Promise<import("./assistant.ts").ProviderLogFailure | void>;
  /** In-memory native appearance only; preference persistence stays in renderer localStorage. */
  setTheme(theme: "system" | "light" | "dark"): Promise<boolean>;
  /** Opaque sRGB #rrggbb canvas and caption roles; also marks the initial appearance ready to show. */
  setWindowBackground(color: string, overlay: { color: string; symbolColor: string }): Promise<void>;
  info(): Promise<DesktopInfo>;
  /** Looks the user up on demand; null for a local account, outside a domain or when the lookup failed. */
  signedInUser?(): Promise<SignedInUser | null>;
  launchAtLogin(): Promise<LoginMode | null>;
  setLaunchAtLogin(mode: LoginMode): Promise<LoginMode>;
  cliIntegration(): Promise<CliIntegrationState>;
  setCliIntegration(enabled: boolean): Promise<CliIntegrationState>;
  setChannel(channel: ReleaseChannel): Promise<DesktopInfo>;
  checkForUpdates(): Promise<void>;
  /** Downloads again the version whose download failed. */
  downloadUpdate(): Promise<void>;
  /** Asks the Editor (onRestartCheck) and restarts to install only if it agrees; otherwise why not. */
  installUpdate(): Promise<RestartCheck>;
  /** Opens the GitHub release page of a version, or the releases list, in the system browser. */
  openReleaseNotes(version?: string): Promise<void>;
  onUpdateState(listener: (state: UpdateState) => void): () => void;
  /** The Editor's restart check. It answers from current state, synchronously. */
  onRestartCheck(check: () => RestartCheck): () => void;
  onPreserveDetachedTab?(listener: (preserve: boolean) => void): () => void;
};

declare global {
  interface Window {
    litzioDesktop?: DesktopBridge;
  }
}
