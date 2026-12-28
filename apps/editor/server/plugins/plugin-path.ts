/** Package-relative names must refer to the same child on every Host. */
export function portablePath(name: string) {
  return name.split("/").every(part => part && part !== "." && part !== ".." &&
    !/[\\:*?"<>|\x00-\x1f]|[. ]$/.test(part) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part));
}
