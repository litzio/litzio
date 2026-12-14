import { createHash } from "node:crypto";
import { brand } from "../../../brand.ts";

// Chromium omits switches from launchItems.args. Use one positional login marker.
const loginMarker = "litzio-launch-at-login";

export function loginSettings(app: Electron.App, runtime: NodeJS.Process) {
  const installed = app.isPackaged && runtime.platform === "win32";
  const soleArgument = installed && runtime.argv.length === 2 ? runtime.argv[1] : undefined;
  const path = runtime.execPath;
  const name = `${brand.appId}.${createHash("sha256").update(path.toLowerCase()).digest("hex").slice(0, 16)}`;
  const options = { path, args: [loginMarker] };

  // openAtLogin only checks the default AppUserModelID. launchItems is filtered by path.
  function current() {
    return app.getLoginItemSettings(options).launchItems.find(entry =>
      entry.scope === "user" && entry.name === name);
  }

  function active(item: Electron.LaunchItems | undefined) {
    return !!item?.enabled && item.args.length === 1 && item.args[0] === loginMarker;
  }

  return {
    startHidden: soleArgument === loginMarker,
    removing: soleArgument === "--remove-login-item",
    read: () => installed ? active(current()) : null,
    write(enabled: unknown) {
      if (!installed || typeof enabled !== "boolean") throw new Error("Invalid Windows startup setting.");
      app.setLoginItemSettings({ ...options, name, openAtLogin: enabled, enabled });
      const item = current();
      if (enabled ? !active(item) : !!item) throw new Error("Could not change Windows startup settings.");
      return enabled;
    },
  };
}
