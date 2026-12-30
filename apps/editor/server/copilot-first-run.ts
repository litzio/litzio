import { statSync } from "node:fs";
import { FIRST_RUN_SHOWN_MS, findExecutable, installedCli, type InstalledCli } from "./provider-executable.ts";

/** Adjustable: how long everyone waits, in total, for a Copilot CLI that has not been ready yet. */
const FIRST_RUN_TIMEOUT_MS = 3 * 60_000;

/** The file a person or an update may replace; its path alone when it cannot be read (an app execution alias). */
export function fileIdentity(file: string) {
  try { const { size, mtimeMs } = statSync(file); return `${file}|${size}|${mtimeMs}`; } catch { return file; }
}

/** The error of a check that used up the first run's limit: checking again would wait as long again. */
export function firstRunTimedOut() {
  return Object.assign(new Error("Copilot ACP request timed out."), { timedOut: true, firstRunTimedOut: true });
}

/**
 * The Copilot CLI unpacks itself the first time each version runs, and starts over when that run is ended midway. Until
 * the CLI has been ready once, one `--version` therefore runs for everyone who needs it, and everyone waiting shares one
 * limit from the first of them on. Afterwards the usual limits apply. Daemon memory only.
 */
export class CopilotFirstRun {
  /** The executable that has been ready, and the one whose `--version` answered. */
  private ready?: string;
  private checked?: string;
  private current?: { startedAt: number; waiting: number; version?: Promise<InstalledCli> };
  private closing = new AbortController();
  constructor(private candidates: () => Iterable<string>, private timeoutMs = FIRST_RUN_TIMEOUT_MS) {}

  /** Everything `read` waits for belongs to one first run, together with every other read in progress. */
  async share<T>(read: () => Promise<T>): Promise<T> {
    const run = this.current ??= { startedAt: performance.now(), waiting: 0 };
    run.waiting++;
    try { return await read(); }
    finally { if (!--run.waiting && this.current === run) this.current = undefined; }
  }
  /** The CLI's first run, joined by everyone; undefined once this executable has been ready, or when there is none. */
  async version(): Promise<InstalledCli | undefined> {
    const file = findExecutable("copilot", this.candidates()) ?? this.candidates()[Symbol.iterator]().next().value;
    if (!file || this.ready === fileIdentity(file)) return undefined;
    this.ready = undefined;
    return this.share(async () => {
      const run = this.current!;
      const result = await (run.version ??= installedCli(this.candidates(), { deadline: run.startedAt + this.timeoutMs, signal: this.closing.signal }));
      if (!result.problem && this.current === run) this.checked = fileIdentity(result.path!);
      return result;
    });
  }
  /** What is left for a request that gets the CLI ready; undefined, the usual limit, once it has been ready. */
  limit(): number | undefined {
    if (this.ready) return undefined;
    return Math.max(1, this.timeoutMs - (this.current ? performance.now() - this.current.startedAt : 0));
  }
  /** The CLI answered a session request, if only to ask for a sign-in. */
  answered() { this.ready ??= this.checked; }
  /**
   * Updated, installed or signed in: the executable may be the same file and still have a new version to unpack.
   * `sameVersion`: only the account may be new, so a first run in progress goes on for everyone.
   */
  reset(sameVersion = false) { this.ready = this.checked = undefined; if (!sameVersion) this.current = undefined; }
  /** The first run has taken longer than a usual version check may. */
  get preparing() { return !this.ready && !!this.current?.version && performance.now() - this.current.startedAt > FIRST_RUN_SHOWN_MS; }
  /** Host shutdown does not wait for a first run: it ends it. */
  async close() {
    this.closing.abort();
    await this.current?.version;
  }
}
