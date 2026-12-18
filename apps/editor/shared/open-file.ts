export const OPEN_FILE_ROUTE = "/api/open-file";
export const OPEN_SUBMISSION_ENV = "LITZIO_ASSISTANT_SUBMISSION_ID";

export type OpenFileIntent = { path: string; beside: boolean };
export type OpenFileReceipt = { status: "queued"; id: string } & OpenFileIntent;
/** A request the Host checked again when the window took it, with the file's Explorer kind. */
export type OpenFileDelivery = OpenFileIntent & { kind: "document" | "image" | "file" };
