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
  private mxc?: Promise<boolean>;

  constructor(private client: CodexAppServer) {
    client.on("disconnected", () => { this.threads.clear(); this.mxc = undefined; });
  }

  forget(id: string) { this.threads.delete(id); }

  private async permitted() {
    const [{ config }, { requirements }] = await Promise.all([
      this.client.request("config/read", { cwd: this.client.cwd }), this.client.request("configRequirements/read"),
    ]);
    const proxy = config.features?.network_proxy;
    const allowed = requirements?.allowedWindowsSandboxImplementations;
    // Do not override an opt-out, a configured proxy table or managed network rules.
    return requirements !== undefined && config.features?.prefer_mxc !== false && (proxy == null || proxy === true) &&
      config.windows?.allow_mxc !== false && (allowed == null || allowed.includes("mxc")) &&
      !requirements?.network && requirements?.featureRequirements?.prefer_mxc !== false &&
      requirements?.featureRequirements?.network_proxy !== false;
  }

  private async probe(directory: string) {
    if (!process.env.SystemRoot) return false;
    const prefix = `permissions.${this.name}`;
    const scratchPath = JSON.stringify(directory);
    // Explicit MXC fails on unsupported devices. Clear inherited proxy variables before testing what Codex supplies.
    return this.client.probeWindowsSandbox([
      "-c", "windows.sandbox=mxc", "-c", "features.prefer_mxc=true", "-c", "features.network_proxy=true",
      "-c", `${prefix}.filesystem={":root"="read",${scratchPath}="write"}`,
      "-c", `${prefix}.network.enabled=true`, "-c", `${prefix}.network.allow_local_binding=true`,
      "-c", `shell_environment_policy.set.TEMP=${scratchPath}`, "-c", `shell_environment_policy.set.TMP=${scratchPath}`,
      "-c", 'shell_environment_policy.set.HTTP_PROXY=""', "-c", 'shell_environment_policy.set.HTTPS_PROXY=""',
      "sandbox", "--include-managed-config", "--permission-profile", this.name, "--",
      path.join(process.env.SystemRoot, "System32", "cmd.exe"), "/d", "/c", "if defined HTTPS_PROXY if defined HTTP_PROXY echo PROXY_OK",
    ]);
  }

  private async confirmed(threadId: string) {
    const names = ["prefer_mxc", "network_proxy"];
    const { data } = await this.client.request("experimentalFeature/list", { threadId, names });
    return names.every(name => data.some((feature: { name: string; enabled: boolean }) => feature.name === name && feature.enabled === true));
  }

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
    const permitted = await this.permitted().catch(() => false);
    const probe = permitted && (this.mxc ??= this.probe(directory).catch(() => false));
    const verified = await probe && probe === this.mxc;
    for (const local of verified ? [true, false] : [false]) {
      const config: Record<string, unknown> = {
        [`permissions.${this.name}.filesystem`]: { ":root": "read", [directory]: "write" },
        [`permissions.${this.name}.network.enabled`]: local,
        "shell_environment_policy.set.TEMP": directory, "shell_environment_policy.set.TMP": directory,
        ...(local && { default_permissions: this.name, "features.prefer_mxc": true, "features.network_proxy": true,
          [`permissions.${this.name}.network.allow_local_binding`]: true }),
      };
      let result;
      try { result = await this.client.request(method, { ...params, permissions: this.name, config }); }
      catch (error) {
        if (!profileRejected(error)) throw error;
        continue;
      }
      const policy = result.sandbox;
      const accepted = result.activePermissionProfile?.id === this.name && !result.activePermissionProfile.extends &&
        policy?.type === "workspaceWrite" &&
        policy.networkAccess === local && policy.excludeTmpdirEnvVar === true && policy.excludeSlashTmp === true &&
        Array.isArray(policy.writableRoots) && policy.writableRoots.length === 1 && policy.writableRoots[0] === directory;
      const id = result.thread.id;
      if (local && !(accepted && await this.confirmed(id).catch(() => false) && probe === this.mxc)) {
        // A live resume would otherwise rejoin the unverified network settings.
        await this.client.request("thread/unsubscribe", { threadId: id });
        continue;
      }
      this.threads.set(id, accepted && directory);
      return result;
    }
    return fallback();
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
