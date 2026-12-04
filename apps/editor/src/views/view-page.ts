import type { ScreenFileOpen, ScreenNotificationOpen } from "@litzio/plugin-sdk";
export type ViewTab={id:string;client:import("../host-client.ts").HostClient;root:string;pdf?:string;html?:string;label?:string;screen?:import("./view-api.ts").ViewScreen;fileOpen?:ScreenFileOpen;notificationOpen?:ScreenNotificationOpen};
export type ScreenTab = ViewTab & { screen: NonNullable<ViewTab["screen"]> };
