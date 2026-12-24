import type { HostClient } from "./host-client.ts";
import { PluginScreenIcon } from "./PluginIcon.tsx";

/** Plugin name in the installed and source lists, after its decorative icon in the text color. */
export function PluginHeading({ client, plugin, name, icon = "LayoutDashboard", digest }: { client: HostClient; plugin: string; name: string; icon?: string; digest?: string }) {
  return <span className="plugin-heading"><PluginScreenIcon client={client} screen={{ plugin, icon, iconDigest: digest }} />{name}</span>;
}
