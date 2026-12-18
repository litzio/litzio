/** The stable browser suite, shared by the runner and its coverage/selection checks.
 * Order feeds eight round-robin shards, balanced by descending measured duration
 * and least-loaded shard from CI run 43428753339 (94 scenarios, 2026-11-13).
 * The clipboard split uses the lighter shard 4 for label checks (CI run 45122790213).
 */
export const STABLE_SCENARIOS = [
  "document-tabs",
  "folder-memory",
  "assistant",
  "panel-headers-assistant",
  "recovery",
  "command-center",
  "figure-authoring",
  "table-authoring",
  "table-tool-placement",
  "caption-selection",
  "image-assets",
  "equation-save-during-edit",
  "mermaid-authoring",
  "property-drafts",
  "desktop-updates",
  "folder-navigation",
  "cross-reference",
  "continuous-editing",
  "save-session",
  "citation-authoring",
  "pending-figure",
  "visual-states",
  "layout-rules",
  "quiet-document",
  "file-actions",
  "table-caption",
  "footnotes",
  "editor-shell",
  "block-move",
  "reference-save-reload",
  "read-view",
  "ui-language",
  "open-files",
  "inline-document-settings",
  "bibliography-connection",
  "short-field-errors",
  "brand-config",
  "figure-draft-race",
  "label-authoring",
  "external-html-paste",
  "notification-center",
  "editor-groups",
  "external-change",
  "recovery-storage",
  "equation-insertion",
  "local-host",
  "assistant-result",
  "inline-math-authoring",
  "source-view",
  "new-document",
  "pre-save-diff",
  "bibliography",
  "document-scroll",
  "selection-toolbar",
  "text-mode",
  "atom-boundaries",
  "table-cell-editing",
  "panel-lists",
  "file-preview",
  "html-preview",
  "writeability-preflight",
  "image-link-preview",
  "focus-caret",
  "plugin-settings-tabs",
  "vite-plugins",
  "link-authoring",
  "color-mode",
  "quote-save-reload",
  "admonition-authoring",
  "outline",
  "structural-block-authoring",
  "code-highlighting",
  "inline-math-split",
  "save-error",
  "basic-blocks",
  "assistant-question",
  "list-format",
  "citations",
  "section-reference",
  "heading-levels",
  "recovery-structure",
  "equation-node-selection-typing",
  "markdown-input",
  "source-view-pending",
  "empty-elements",
  "ui-gallery",
  "reference-preview",
  "draft-notice-layout",
  "app-reset",
  "list-authoring",
  "document-title",
  "numbering-mode",
  "document-session",
  "provider-session-log",
  "ui-prose-wrap",
  "reveal-folder",
  "markdown-paste",
  "metadata-popover",
  "linked-document-view",
  "activity-bar",
  "clipboard-label-paste",
  "external-checklist-paste",
  "save-during-edit",
  "assistant-cli-update",
  "assistant-ollama",
  "document-find",
  "heading-folding",
  "highlight-sets",
  "document-character-count",
  "file-move",
  "save-as",
  "localized-samples",
  "document-tab-memory",
  "document-tab-startup",
  "folder-memory-restoration",
  "assistant-notifications",
  "workflows",
  "assistant-history",
  "assistant-settings",
  "assistant-tabs",
  "settings-modal",
  "timeseries",
  "timeseries-presets",
  "timeseries-readers",
  "assistant-ready",
  "assistant-attachments",
];

/** These scenarios inspect notification content, actions, history or stacking.
 * All others assume the floating center is absent (#1003 owner decision).
 */
export const NOTIFICATION_SCENARIOS = [
  "plugin-screen-connection",
  "workflows",
  "assistant-cli-update",
  "http-plugins",
  "http-host",
  "ui-gallery",
  "desktop-updates",
  "reveal-folder",
  "color-mode",
  "image-assets",
  "pending-figure",
  "writeability-preflight",
  "notification-center",
  "assistant-notifications",
  "assistant",
  "assistant-history",
  "assistant-tabs",
  "assistant-settings",
  "assistant-result",
  "numbering-mode",
  "continuous-editing",
  "cross-reference",
  "link-authoring",
  "document-tab-startup",
  "editor-shell",
  "equation-node-selection-typing",
  "external-change",
  "external-html-paste",
  "markdown-paste",
  "clipboard-label-paste",
  "external-checklist-paste",
  "file-actions",
  "file-move",
  "folder-navigation",
  "footnotes",
  "mermaid-authoring",
  "open-files",
  "read-view",
  "reference-save-reload",
  "save-error",
  "save-session",
  "recovery",
  "source-view-pending",
  "structural-block-authoring",
  "table-authoring",
  "text-mode",
  "ui-language",
  "document-view-editing",
  "highlight-sets",
];

/** Production HTTP has a different startup and filesystem policy; run it against its own Host. */
export const HTTP_SCENARIOS = ["plugin-screen-code", "plugin-screen-connection", "http-host", "http-plugins", "document-view-editing", "plugin-file-actions", "plugin-multi-screens"];

/** Select before starting a server probe or browser; an invalid/empty shard must fail. */
export function selectBrowserScenarios(args: readonly string[]): {
  scenarios: string[];
  screenshots: boolean;
  shard?: string;
} {
  const screenshots = args.includes("--screenshots");
  const shards = args.filter(arg => arg.startsWith("--shard"));
  const requested = args.filter(arg => arg !== "--screenshots" && !arg.startsWith("--shard"));
  if (requested.some(name => HTTP_SCENARIOS.includes(name)) && requested.some(name => !HTTP_SCENARIOS.includes(name))) {
    throw new Error("Run HTTP Host scenarios separately from Vite scenarios.");
  }
  if (shards.length > 1) throw new Error("Specify --shard only once.");
  if (shards.length) {
    const match = /^--shard=([1-9]\d*)\/([1-9]\d*)$/.exec(shards[0]!);
    if (!match) throw new Error("Use --shard=<index>/<count> with positive integers.");
    const index = Number(match[1]);
    const count = Number(match[2]);
    if (!Number.isSafeInteger(index) || !Number.isSafeInteger(count) || index > count || count > STABLE_SCENARIOS.length) {
      throw new Error("Shard index must be within its count, and every shard must contain scenarios.");
    }
    if (requested.length || screenshots) throw new Error("Use --shard with the full stable suite, without names or --screenshots.");
    return {
      scenarios: STABLE_SCENARIOS.filter((_, position) => position % count === index - 1),
      screenshots: false,
      shard: `${index}/${count}`,
    };
  }
  if (screenshots && (requested.length !== 1 || !["activity-bar", "timeseries-readers", "timeseries-presets", "settings-modal", "admonition-authoring", "workflows", "assistant-notifications", "panel-headers-assistant", "metadata-popover-capture", "plugin-settings-tabs", "local-host", "vite-plugins", "provider-session-log", "save-session", "numbering-mode", "document-scroll", "heading-levels", "brand-config", "assistant", "assistant-attachments", "assistant-history", "assistant-settings", "assistant-tabs", "assistant-question", "assistant-result", "assistant-cli-update", "assistant-ollama", "read-view", "text-mode", "draft-notice-layout", "color-mode", "selection-toolbar", "ui-prose-wrap", "short-field-errors", "reference-preview", "image-link-preview", "document-title", "list-format", "link-authoring", "panel-lists", "pre-save-diff", "external-change", "reveal-folder", "save-error", "mermaid-authoring", "image-assets", "inline-math-authoring", "empty-elements", "inline-document-settings", "file-actions", "file-move", "save-as", "table-caption", "table-cell-editing", "table-authoring", "figure-authoring", "source-view", "cross-reference", "command-center", "localized-samples", "file-preview", "html-preview", "ui-language", "quiet-document", "folder-navigation", "desktop-updates", "open-files", "document-tabs", "editor-groups", "recovery", "recovery-structure", "footnotes", "citations", "bibliography", "bibliography-connection", "ui-gallery", "linked-document-view", "document-find", "heading-folding", "highlight-sets", "document-character-count", ...HTTP_SCENARIOS].includes(requested[0]!))) {
    throw new Error("Use: pnpm browser:test reference-preview|image-link-preview|document-title|list-format|panel-lists|mermaid-authoring|image-assets|figure-authoring|source-view|quiet-document|folder-navigation|desktop-updates|open-files|document-tabs|footnotes|citations|bibliography|bibliography-connection|http-host --screenshots");
  }
  return { scenarios: requested.length ? requested : [...STABLE_SCENARIOS], screenshots };
}
