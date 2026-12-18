/**
 * The Host's image reference scope, by path: documents in the image folder, its parent, or a folder
 * directly below either (automatic read rule in reverse). It only chooses which of this window's
 * drafts to inspect closely; the Host decides references by file identity.
 */
export function inImageReferenceScope(image: string, document: string): boolean {
  const windows = /^[A-Za-z]:|\\/.test(image);
  const parts = (value: string) => value.split(windows ? /[\\/]+/ : /\/+/).filter(Boolean).map(part => windows ? part.toLowerCase() : part);
  const folder = parts(image).slice(0, -1), parent = folder.slice(0, -1), documentFolder = parts(document).slice(0, -1);
  const same = (first: string[], second: string[]) => first.length === second.length && first.every((part, index) => part === second[index]);
  const above = documentFolder.slice(0, -1);
  return same(documentFolder, folder) || same(above, folder) ||
    parent.length > 0 && (same(documentFolder, parent) || same(above, parent));
}
