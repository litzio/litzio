import type { HostClient } from "./host-client.ts";
import { PluginIcon } from "./PluginIcon.tsx";
import { viewScreenIcon } from "./views/view-screen-icon.ts";

/** Plugin name in the installed and source lists, after its decorative icon in the text color. */
export function PluginHeading({ client, plugin, name, icon = "LayoutDashboard", digest }: { client: HostClient; plugin: string; name: string; icon?: string; digest?: string }) {
  const Icon = viewScreenIcon(icon);
  return <span className="plugin-heading"><PluginIcon client={client} plugin={plugin} digest={digest} mono fallback={<Icon className="plugin-icon" aria-hidden="true" />} />{name}</span>;
}
