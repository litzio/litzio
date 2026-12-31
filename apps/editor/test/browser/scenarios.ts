/** The stable browser suite, shared by the runner and its coverage/selection checks.
 * Eight round-robin shards balanced by median scenario duration from CI runs
 * 50233864197, 50238331746, 50239714429, 50239717449 and 50245139294.
 */
export const STABLE_SCENARIOS = [
  "assistant",
  "recovery",
  "folder-navigation",
  "save-session",
  "document-tab-startup",
  "file-actions",
  "command-center",
  "folder-memory-restoration",
  "table-cell-editing",
  "highlight-sets",
  "caption-selection",
  "table-authoring",
  "figure-authoring",
  "cross-reference",
  "clipboard-label-paste",
  "vite-plugins",
  "image-assets",
  "visual-states",
  "desktop-updates",
  "workflows",
  "folder-memory",
  "markdown-paste",
  "mermaid-authoring",
  "continuous-editing",
  "equation-save-during-edit",
  "layout-rules",
  "local-host",
  "table-caption",
  "property-drafts",
  "quiet-document",
  "assistant-history",
  "editor-groups",
  "inline-math-authoring",
  "pre-save-diff",
  "pending-figure",
  "reference-save-reload",
  "open-files",
  "assistant-tabs",
  "notification-center",
  "footnotes",
  "assistant-ready",
  "document-tab-memory",
  "text-mode",
  "citation-authoring",
  "ui-language",
  "document-scroll",
  "block-move",
  "editor-shell",
  "link-authoring",
  "assistant-result",
  "read-view",
  "inline-document-settings",
  "metadata-popover",
  "bibliography-connection",
  "assistant-question",
  "recovery-storage",
  "ui-gallery",
  "figure-draft-race",
  "selection-toolbar",
  "external-html-paste",
  "list-authoring",
  "label-authoring",
  "assistant-cli-update",
  "short-field-errors",
  "document-tabs",
  "focus-caret",
  "assistant-settings",
  "timeseries",
  "bibliography",
  "source-view",
  "external-change",
  "table-tool-placement",
  "brand-config",
  "timeseries-presets",
  "file-preview",
  "timeseries-readers",
  "document-find",
  "equation-insertion",
  "admonition-authoring",
  "color-mode",
  "structural-block-authoring",
  "writeability-preflight",
  "atom-boundaries",
  "basic-blocks",
  "document-title",
  "code-highlighting",
  "panel-lists",
  "activity-bar",
  "markdown-input",
  "new-document",
  "recovery-structure",
  "equation-node-selection-typing",
  "image-link-preview",
  "reveal-folder",
  "reference-preview",
  "inline-math-split",
  "heading-levels",
  "quote-save-reload",
  "assistant-ollama",
  "linked-document-view",
  "save-error",
  "heading-folding",
  "outline",
  "localized-samples",
  "plugin-settings-tabs",
  "assistant-notifications",
  "app-reset",
  "settings-modal",
  "section-reference",
  "list-format",
  "draft-notice-layout",
  "citations",
  "source-view-pending",
  "provider-session-log",
  "assistant-attachments",
  "ui-prose-wrap",
  "html-preview",
  "file-move",
  "external-checklist-paste",
  "save-as",
  "document-session",
  "save-during-edit",
  "numbering-mode",
  "document-character-count",
  "empty-elements",
  "panel-headers-assistant",
  "save-before-update",
  "panel-motion",
  "recovery-reload",
];

/** These scenarios inspect notification content, actions, history or stacking.
 * All others assume the floating center is absent (#1003 owner decision).
 */
export const NOTIFICATION_SCENARIOS = [
  "plugin-settings-tabs",
  "html-preview",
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
  "recovery-reload",
  "source-view-pending",
  "structural-block-authoring",
  "table-authoring",
  "text-mode",
  "ui-language",
  "document-view-editing",
  "highlight-sets",
];

/** Production HTTP has a different startup and filesystem policy; run it against its own Host. */
export const HTTP_SCENARIOS = ["plugin-screen-code", "plugin-screen-lifecycle", "plugin-screen-connection", "http-host", "http-plugins", "document-view-editing", "plugin-file-actions", "plugin-multi-screens"];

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
  if (screenshots && (requested.length !== 1 || !["activity-bar", "timeseries-readers", "timeseries-presets", "settings-modal", "admonition-authoring", "workflows", "assistant-notifications", "panel-headers-assistant", "metadata-popover-capture", "plugin-settings-tabs", "local-host", "vite-plugins", "provider-session-log", "save-session", "numbering-mode", "document-scroll", "heading-levels", "brand-config", "assistant", "assistant-attachments", "assistant-history", "assistant-settings", "assistant-tabs", "assistant-question", "assistant-result", "assistant-cli-update", "assistant-ollama", "read-view", "text-mode", "draft-notice-layout", "color-mode", "selection-toolbar", "ui-prose-wrap", "short-field-errors", "reference-preview", "image-link-preview", "document-title", "list-format", "link-authoring", "panel-lists", "pre-save-diff", "external-change", "reveal-folder", "save-error", "mermaid-authoring", "image-assets", "inline-math-authoring", "empty-elements", "inline-document-settings", "file-actions", "file-move", "save-as", "table-caption", "table-cell-editing", "table-authoring", "figure-authoring", "source-view", "cross-reference", "command-center", "localized-samples", "file-preview", "html-preview", "ui-language", "quiet-document", "folder-navigation", "desktop-updates", "save-before-update", "open-files", "document-tabs", "editor-groups", "recovery", "recovery-reload", "recovery-structure", "footnotes", "citations", "bibliography", "bibliography-connection", "ui-gallery", "linked-document-view", "document-find", "heading-folding", "highlight-sets", "document-character-count", ...HTTP_SCENARIOS].includes(requested[0]!))) {
    throw new Error("Use: pnpm browser:test reference-preview|image-link-preview|document-title|list-format|panel-lists|mermaid-authoring|image-assets|figure-authoring|source-view|quiet-document|folder-navigation|desktop-updates|open-files|document-tabs|footnotes|citations|bibliography|bibliography-connection|http-host --screenshots");
  }
  return { scenarios: requested.length ? requested : [...STABLE_SCENARIOS], screenshots };
}
