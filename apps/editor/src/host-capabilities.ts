import { hostConnection } from "./host-client.ts";
export function fileDeletion() {
  return hostConnection.get().capabilities?.fileDeletion ?? "unavailable";
}
export async function connectHost(): Promise<void> {
  await hostConnection.connect();
}
