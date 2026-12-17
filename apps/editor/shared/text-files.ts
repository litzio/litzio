/** Existing files with these extensions open as plain text. Core admission decides `.md` separately. */
export const PLAIN_TEXT_EXTENSIONS = [".txt", ".json", ".yaml", ".yml", ".toml", ".xml", ".ini", ".log"] as const;
/** Opening and saving limit of the plain-text extensions. `.md` has no limit. */
export const PLAIN_TEXT_MAX_BYTES = 2 * 1024 * 1024;
/** `DocumentErrorResponse.code` of a plain-text file or text over the limit. */
export const TEXT_FILE_TOO_LARGE = "text-file-too-large";

const plainText = new RegExp(`[^\\\\/](?:${PLAIN_TEXT_EXTENSIONS.map(extension => "\\" + extension).join("|")})$`, "i");

export const isPlainTextFile = (path: string): boolean => plainText.test(path);
/** Files an editor tab opens: Markdown and plain text. */
export const isEditorFile = (path: string): boolean => /[^\\/]\.md$/i.test(path) || isPlainTextFile(path);
