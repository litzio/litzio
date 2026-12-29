import { type ChildProcess } from "node:child_process";
import { daemonChannel, startDaemonChild, daemonDirectory, daemonPort, discoverDaemonForStart, readDaemonLock, reclaimStaleDaemon, inspectDaemon, readDaemonRecord, daemonRpc, type DaemonChannel, type DaemonRecord } from "../../editor/server/daemon-state.ts";
import { terminateDaemon, verifyDaemonOwner } from "./daemon-termination.ts";
import { DAEMON_PROTOCOL, sameInstance, type DaemonHealth } from "../../editor/server/daemon-protocol.ts";

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** The same local CLI run/lock path. A private IPC pipe owns only the instance this Desktop spawned. */
export class DesktopDaemon {
  record!: DaemonRecord;
  health!: DaemonHealth;
  private owned?: DaemonRecord;
  private child?: ChildProcess;
  private awaitingReady?: ChildProcess;
  private readonly shutdown = new AbortController();
  private connecting?: Promise<void>;
  private unanswered?: { record: DaemonRecord; retryAt: number; confirmed: boolean };
  private probeRevision = 0;
  private stopping = false;
  readonly channel: DaemonChannel;
  constructor(readonly version: string, private bin: string, private entry: string, private log: (message: string) => void = () => {}) {
    this.channel = daemonChannel(version);
  }
  get needsRestartProbe() { return !!this.unanswered; }
  connect(restartInstance?: string, progress?: (stage: "starting" | "connecting") => void): Promise<void> {
    return this.connecting ??= this.findOrStart(restartInstance, progress).finally(() => { this.connecting = undefined; });
  }
  private clearUnanswered() {
    this.unanswered = undefined;
    this.probeRevision++; // Ignore failures of probes that started before the response or reset.
  }
  private async inspect(record: DaemonRecord) {
    const revision = this.probeRevision;
    try {
      const health = await inspectDaemon(record, this.version, () => {});
      this.clearUnanswered();
      return health;
    } catch (error) {
      const failure = error instanceof Error ? error.cause : undefined;
      const refused = failure instanceof TypeError && (failure.cause as NodeJS.ErrnoException | undefined)?.code === "ECONNREFUSED";
      const timeout = failure instanceof Error && failure.name === "TimeoutError";
      const previous = this.unanswered?.record;
      if (this.stopping || !(timeout || refused) || record.protocolVersion !== DAEMON_PROTOCOL) this.clearUnanswered();
      else if (revision === this.probeRevision && (!previous || !sameInstance(previous, record) ||
          previous.processStartedAt !== record.processStartedAt)) {
        // A timeout already consumed the 10-second health deadline.
        this.unanswered = { record, retryAt: refused ? performance.now() + 10_000 : 0, confirmed: false };
      }
      throw error;
    }
  }
  /** Space the two probes even when TCP refuses immediately. A response or stop cancels the candidate. */
  async restartTarget(): Promise<string | undefined> {
    const target = this.unanswered;
    if (!target) return;
    while (performance.now() < target.retryAt) await delay(Math.ceil(target.retryAt - performance.now()));
    if (this.unanswered !== target) return;
    try { await this.inspect(target.record); }
    catch {
      if (this.unanswered !== target) return;
      await verifyDaemonOwner(this.channel, target.record);
      if (this.unanswered !== target) return;
      target.confirmed = true;
      return target.record.instanceId;
    }
  }
  private async findOrStart(restartInstance?: string, progress?: (stage: "starting" | "connecting") => void): Promise<void> {
    const directory = daemonDirectory(this.channel);
    if (restartInstance !== undefined) {
      const target = this.unanswered?.confirmed ? this.unanswered.record : undefined;
      if (!target || target.instanceId !== restartInstance) throw new Error("Cannot verify daemon ownership.");
      if (await this.restartTarget() !== restartInstance) throw new Error("Daemon no longer stalled.");
      await terminateDaemon(this.channel, target, "confirmed restart", this.log);
      if (this.owned && sameInstance(this.owned, target)) this.owned = undefined;
    }
    this.clearUnanswered();
    const port = daemonPort(this.channel);
    const discovery = await discoverDaemonForStart(directory, port, record => this.inspect(record));
    let { record } = discovery;
    if (!record) {
      this.clearUnanswered();
      const result = await startDaemonChild({ directory, bin: this.bin,
        args: [this.entry, "daemon", "run", "--channel", this.channel], launcher: "desktop",
        signal: this.shutdown.signal,
        onChild: child => {
          this.child = this.awaitingReady = child;
          this.owned = undefined;
          // Ready can precede discovery and ownership validation. A startup error also starts cleanup.
          child.once("message", () => { if (this.awaitingReady === child) this.awaitingReady = undefined; });
          if (child.pid) progress?.("starting");
        } });
      if (result.identity) progress?.("connecting");
      record = result.record;
      const identity = result.identity;
      if (record && identity && this.child?.pid === record.pid && sameInstance(record, identity)) {
        this.owned = record;
      }
    }
    if (!record) throw new Error("Daemon startup was not confirmed. Inspect daemon.log.");
    if (record.url !== `http://127.0.0.1:${port}`) throw new Error("Expected the fixed local daemon origin. Remote and manual daemons are not Desktop targets.");
    this.health = discovery.health ?? await this.inspect(record);
    this.record = record;
  }
  async stopExplicitly(): Promise<void> {
    const record = this.record;
    this.stopping = true;
    this.clearUnanswered();
    try {
      await daemonRpc(record, "/daemon/stop", { ...record, confirm: true });
      for (let i = 0; i < 100; i++) {
        const current = readDaemonRecord(daemonDirectory(this.channel));
        if (!current || !sameInstance(current, record)) return;
        await delay(100);
      }
      throw new Error("Daemon shutdown was not confirmed; inspect its log.");
    } finally { this.stopping = false; }
  }
  async check(): Promise<void> { await this.inspect(this.record); }
  async close(reason?: "tray" | "startup-cancel"): Promise<void> {
    // Cancel the handshake before waiting for connect, including a launch still in discovery.
    this.shutdown.abort();
    await this.connecting?.catch(() => {});
    const child = this.child, owned = this.owned;
    if (!child?.pid) return;
    // Closing the IPC pipe also handles crashes; never stop a CLI-owned or replaced instance.
    if (child.connected) child.disconnect();
    const directory = daemonDirectory(this.channel);
    const exited = () => child.exitCode != null || child.signalCode != null;
    const deadline = Date.now() + 10_000;
    let cancelledLock: ReturnType<typeof readDaemonLock>;
    if (reason === "startup-cancel" && this.awaitingReady === child) {
      const grace = Date.now() + 2_000;
      while (!exited() && Date.now() < grace) await delay(100);
      // Discovery is published just before ready. Protect it even if the IPC message was in flight.
      if (!exited() && this.awaitingReady === child) {
        const lock = readDaemonLock(directory);
        if (readDaemonRecord(directory)?.pid !== child.pid) {
          this.log(`boot cancelled: stopping unready child ${child.pid}`);
          if (child.kill() && lock?.pid === child.pid) cancelledLock = lock;
        }
      }
    }
    while (!exited() && Date.now() < deadline) await delay(100);
    if (!exited() && reason === "tray" && owned) {
      await terminateDaemon(this.channel, owned, "Desktop shutdown timeout", this.log);
      // The OS handle can signal before Node dispatches the child exit event.
      for (let i = 0; i < 50 && !exited(); i++) await delay(100);
    }
    // A killed child cannot release its startup lock. Recheck the exact generation after exit.
    if (cancelledLock && exited()) reclaimStaleDaemon(directory, { ...cancelledLock, executable: this.bin });
    const record = readDaemonRecord(directory), lock = readDaemonLock(directory);
    // Before ready, a matching PID can block confirmation but never authorizes a kill or deletion.
    if (!exited() || [record, lock].some(item => item && (owned ? sameInstance(item, owned) : item.pid === child.pid))) {
      throw new Error("Desktop daemon shutdown was not confirmed; inspect its log.");
    }
    this.owned = undefined;
    this.child = this.awaitingReady = undefined;
  }
}
