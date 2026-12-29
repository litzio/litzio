import { createHash } from "node:crypto";
import type { LoginMode } from "../../editor/shared/desktop-bridge.ts";
import { brand } from "../../../brand.ts";

// Chromium omits switches from launchItems.args. Use one positional login marker.
const markers = { tray: "litzio-launch-at-login", window: "litzio-open-at-login" };

export function loginSettings(app: Electron.App, runtime: NodeJS.Process) {
  const installed = app.isPackaged && runtime.platform === "win32" && runtime.env?.LITZIO_COPILOT_TRIAL !== "1";
  const soleArgument = installed && runtime.argv.length === 2 ? runtime.argv[1] : undefined;
  const path = runtime.execPath;
  const name = `${brand.appId}.${createHash("sha256").update(path.toLowerCase()).digest("hex").slice(0, 16)}`;

  // openAtLogin only checks the default AppUserModelID. launchItems is filtered by path.
  function current() {
    return app.getLoginItemSettings({ path }).launchItems.find(entry =>
      entry.scope === "user" && entry.name === name);
  }

  function modeOf(item: Electron.LaunchItems | undefined): LoginMode {
    if (!item?.enabled || item.args.length !== 1) return "off";
    if (item.args[0] === markers.tray) return "tray";
    return item.args[0] === markers.window ? "window" : "off";
  }

  return {
    startHidden: soleArgument === markers.tray,
    removing: soleArgument === "--remove-login-item",
    read: () => installed ? modeOf(current()) : null,
    write(mode: unknown) {
      if (!installed || (mode !== "off" && mode !== "tray" && mode !== "window")) {
        throw new Error("Invalid Windows startup setting.");
      }
      const enabled = mode !== "off";
      const args = mode === "off" ? [] : [markers[mode]];
      app.setLoginItemSettings({ path, args, name, openAtLogin: enabled, enabled });
      const item = current();
      if (enabled ? modeOf(item) !== mode : !!item) throw new Error("Could not change Windows startup settings.");
      return mode;
    },
  };
}
