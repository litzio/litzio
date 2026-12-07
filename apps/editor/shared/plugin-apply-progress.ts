export const PLUGIN_APPLY_STAGES = ["checking", "downloading", "dependencies", "replacing", "restarting", "packaging", "publishing"] as const;
export type PluginApplyStage = typeof PLUGIN_APPLY_STAGES[number];
export type MissingPluginBundleReason = "version-unlisted" | "plugin-unlisted";

export const PLUGIN_APPLY_LABELS = {
  checking: "Check source",
  downloading: "Download",
  dependencies: "Install dependencies",
  replacing: "Replace copy",
  restarting: "Restart",
  packaging: "Package",
  publishing: "Publish",
} as const satisfies Record<PluginApplyStage, string>;

export type PluginApplyProgress = {
  requestId: string;
  target: string;
  sourceId?: string;
  action: "register" | "install" | "update" | "reload" | "publish";
  willRestart: boolean;
  stages: PluginApplyStage[];
  stageStartedAt: number;
  finishedAt?: number;
  error?: string;
  code?: string;
  reason?: MissingPluginBundleReason;
  download?: { received: number; total?: number };
  upload?: { sent: number; total: number };
};
