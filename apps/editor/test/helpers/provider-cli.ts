import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ProviderUpdates } from "../../server/provider-updates.ts";
import type { ProviderConnections } from "../../server/provider-connections.ts";
import type { ProviderCli } from "../../shared/assistant.ts";

const dispatcher = fileURLToPath(new URL("../fixtures/provider-cli.mjs", import.meta.url));
export type FakeCliState = { version: string; help?: boolean; update?: "ok" | "slow" | "fail" | "hang"; next?: string; updates?: number; pid?: number;
  /** A fake winget copies `installFrom` to `installTo`; `args` holds the last install or login arguments. */
  install?: "ok" | "fail"; installFrom?: string; installTo?: string; args?: string[];
  /** `login` waits until `approved`. */
  login?: "fail"; approved?: boolean;
  /** `--version` answers after this long. */
  versionMs?: number;
  /** The first run of each version takes this long, and starts over when it was ended midway. */
  unpackMs?: number };

/** An installed-CLI launcher (a .cmd on Windows) named `name`, whose behavior the returned state file controls. */
export function fakeProviderCli(root: string, state: FakeCliState, name = "provider") {
  const file = path.join(root, "cli-state.json"), bin = path.join(root, process.platform === "win32" ? `${name}.cmd` : name);
  writeFileSync(file, JSON.stringify(state));
  // cmd reads a .cmd in its own code page, so the state file's path stays ASCII there.
  const encoded = Buffer.from(file).toString("base64url");
  writeFileSync(bin, process.platform === "win32" ? `@"${process.execPath}" "${dispatcher}" ${encoded} %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${dispatcher}" ${encoded} "$@"\n`);
  if (process.platform !== "win32") chmodSync(bin, 0o755);
  let lastState = state;
  const read = () => {
    const json = readFileSync(file, "utf8");
    // Use the last complete state if the fixture has truncated the file but not yet written it.
    if (json !== "") lastState = JSON.parse(json) as FakeCliState;
    return lastState;
  };
  return {
    bin,
    /** Fixture arguments for `bin`. cmd gets a .cmd launcher's arguments as written, so paths are quoted here; the product's own have no spaces. */
    args: (...args: string[]) => process.platform === "win32" ? args.map(arg => `"${arg}"`) : args,
    read,
    /** The CLI's runs so far, by first argument: `--version`, `--help`, a provider command or the fixture it starts. */
    runs: () => existsSync(`${file}.runs`) ? readFileSync(`${file}.runs`, "utf8").split("\n").filter(Boolean) : [],
    /** The process unpacking the CLI, or the last one that did. */
    unpacking: () => existsSync(`${file}.unpacking`) ? Number(readFileSync(`${file}.unpacking`, "utf8")) : undefined,
    write: (next: Partial<FakeCliState>) => {
      const updated = { ...read(), ...next };
      writeFileSync(file, JSON.stringify(updated));
      lastState = updated;
    },
  };
}

/** Replace the public release source; tests never reach GitHub. */
export function useReleaseSource(connection: ProviderConnections, options: ConstructorParameters<typeof ProviderUpdates>[1]) {
  Object.assign(connection, { updates: new ProviderUpdates(provider => provider === "copilot" ? connection.copilot.candidates() : connection.client.candidates(), { ...connection.updateOptions, ...options }) });
}

export async function settled(connection: ProviderConnections, provider: ProviderCli) {
  while (connection.updates.state(provider).status === "running") await new Promise(resolve => setTimeout(resolve, 50));
  return connection.updates.state(provider);
}
