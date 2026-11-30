export const PLUGIN_APPLY_STAGES = ["checking", "downloading", "dependencies", "replacing", "restarting"] as const;
export type PluginApplyStage = typeof PLUGIN_APPLY_STAGES[number];

export const PLUGIN_APPLY_LABELS = {
  checking: "Check source",
  downloading: "Download",
  dependencies: "Install dependencies",
  replacing: "Replace copy",
  restarting: "Restart",
} as const satisfies Record<PluginApplyStage, string>;

export type PluginApplyProgress = {
  requestId: string;
  target: string;
  action: "register" | "install" | "update";
  willRestart: boolean;
  stages: PluginApplyStage[];
  stageStartedAt: number;
  finishedAt?: number;
  error?: string;
  download?: { received: number; total?: number };
};
