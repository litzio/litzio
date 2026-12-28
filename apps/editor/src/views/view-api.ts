import type { ScreenCheck } from "../../shared/screen-check.ts";
import type { HostClient } from "../host-client.ts";
import type { PluginActivation } from "../../shared/plugin-activation.ts";
import type { FileActionContribution, PluginBadge, PluginNotification } from "@litzio/plugin-sdk";
export type ViewScreen={activation?:PluginActivation;entry:string;code?:string;codeRevision?:string;iconDigest?:string;plugin:string;id:string;title:string;icon:string;primary:boolean;fileActions?:FileActionContribution[]};
export type HostPluginNotification = PluginNotification & { occurrence: string; plugin: string; name: string };
export type PluginUpdate = { id: string; name: string; version: string | null; contentId: string };
export type ViewResult={fileActionsState?:"loading"|"ready"|"unavailable";badges?:Record<string, PluginBadge>; updates?:PluginUpdate[]; check?:ScreenCheck; screens?:ViewScreen[]; notifications?:HostPluginNotification[]};
// A single hyphen inside a manifest ID must not alias a plugin/screen pair.
export const screenTabId = ({ plugin, id }: Pick<ViewScreen, "plugin" | "id">) => `screen-${plugin}${id === "main" ? "-" : "--"}${id}`;
export async function viewRequest(client:HostClient,input:unknown,signal?:AbortSignal):Promise<ViewResult>{
 signal?.throwIfAborted();const response=await client.request("/api/plugin-screens",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),signal});const result=await response.json();signal?.throwIfAborted();if(!response.ok)throw new Error("Screen unavailable");return result;
}
