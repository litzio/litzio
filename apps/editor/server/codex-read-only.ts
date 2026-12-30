import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import path from "node:path";
import type { CodexAppServer } from "./codex-app-server.ts";

// One reusable directory per assistant workspace. Never recursively delete assistant output.
function scratch(cwd: string) {
  try {
    const directory = path.join(realpathSync.native(cwd), "read-only-tmp");
    if (!lstatSync(directory, { throwIfNoEntry: false })) mkdirSync(directory, { recursive: true });
    const stat = lstatSync(directory);
    if (stat.isDirectory() && !stat.isSymbolicLink() && realpathSync.native(directory) === directory) return directory;
  } catch { /* A missing or unsafe scratch directory leaves the original sandbox intact. */ }
}

/** Only an explicit configuration rejection can be retried before turn admission. */
export function profileRejected(error: unknown) {
  const { providerCode, message } = error as { providerCode?: number; message?: string };
  return (providerCode === -32600 || providerCode === -32602) &&
    /failed to load configuration|invalid thread settings override|permissions|permission profile|sandbox_mode|shell_environment_policy/i.test(message ?? "");
}

export class CodexReadOnly {
  // Avoid merging a user's existing named profile into the Host's grant.
  private readonly name = "litzio-" + randomUUID();
  // Only read-only sessions are tracked. False means Codex must get explicit readOnly on each turn.
  private readonly threads = new Map<string, string | false>();

  constructor(private client: CodexAppServer) {
    client.on("disconnected", () => this.threads.clear());
  }

  forget(id: string) { this.threads.delete(id); }

  async open(method: "thread/start" | "thread/resume", params: Record<string, unknown>, readOnly: boolean) {
    const ordinary = () => this.client.request(method, { ...params, sandbox: "read-only" });
    // A cold resume can precede model discovery. Launch determines profile support.
    if (readOnly && process.platform === "win32") await this.client.connect();
    if (!readOnly || !this.client.supportsWindowsProfiles) return ordinary();
    const directory = scratch(this.client.cwd);
    const fallback = async () => {
      const result = await ordinary();
      this.threads.set(result.thread.id, false);
      return result;
    };
    if (!directory) return fallback();
    const config = {
      [`permissions.${this.name}.filesystem`]: { ":root": "read", [directory]: "write" },
      [`permissions.${this.name}.network.enabled`]: false,
      "shell_environment_policy.set.TEMP": directory, "shell_environment_policy.set.TMP": directory,
    };
    let result;
    try { result = await this.client.request(method, { ...params, permissions: this.name, config }); }
    catch (error) {
      if (!profileRejected(error)) throw error;
      return fallback();
    }
    const policy = result.sandbox;
    const accepted = result.activePermissionProfile?.id === this.name && !result.activePermissionProfile.extends &&
      policy?.type === "workspaceWrite" &&
      policy.networkAccess === false && policy.excludeTmpdirEnvVar === true && policy.excludeSlashTmp === true &&
      Array.isArray(policy.writableRoots) && policy.writableRoots.length === 1 && policy.writableRoots[0] === directory;
    this.threads.set(result.thread.id, accepted && directory);
    return result;
  }

  async prepare(threadId: string, readOnly: boolean, approvalPolicy: string) {
    if (!this.client.supportsWindowsProfiles) return;
    // TEMP/TMP are sticky. A live resume rejoins the old environment unless we unsubscribe first.
    if (this.threads.has(threadId) !== readOnly) {
      await this.client.request("thread/unsubscribe", { threadId });
      this.forget(threadId);
      await this.open("thread/resume", { threadId, cwd: this.client.cwd, approvalPolicy, excludeTurns: true }, readOnly);
    }
  }

  permission(threadId: string) {
    const directory = this.threads.get(threadId);
    return directory && scratch(this.client.cwd) === directory ? this.name : undefined;
  }
}
