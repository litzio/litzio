import { lstatSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const RESET_RECEIPT_PREFIX = "litzio-reset-result-";

export function resetReceiptDirectory(receipt: string): string {
  const directory = path.dirname(path.resolve(receipt));
  if (path.basename(receipt) !== "result.json" || path.dirname(directory) !== path.resolve(tmpdir())
    || !path.basename(directory).startsWith(RESET_RECEIPT_PREFIX)) {
    throw new Error("Invalid reset receipt location.");
  }
  return directory;
}

/** Delete the single handoff file and its empty directory, including a missing receipt. */
export function removeResetReceipt(receipt: string): void {
  const directory = resetReceiptDirectory(receipt);
  const stat = lstatSync(directory, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory()) throw new Error("Reset receipt directory is not a local directory.");
  const file = lstatSync(receipt, { throwIfNoEntry: false });
  if (file) {
    if (!file.isFile()) throw new Error("Reset receipt is not a local regular file.");
    unlinkSync(receipt);
  }
  // rmdir never removes unexpected additions to this directory.
  rmdirSync(directory);
}
