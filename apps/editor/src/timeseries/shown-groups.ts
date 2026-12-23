import type { AssistantConversationInput } from "../../shared/assistant.ts";
import { DOCUMENT_GROUPS_LIMIT } from "../../shared/assistant-limits.ts";
import type { HostClient } from "../host-client.ts";

/** A group's name, or its number in the file when the reader gives no name. */
export type GroupId = string | number;
/** Reads the groups hidden in the active file's viewer when a message is sent. */
export type DocumentGroups = () => Omit<NonNullable<AssistantConversationInput["document"]>, "path">;
type SignalList = { client: HostClient; path: string; ids: GroupId[]; hidden: ReadonlySet<GroupId> };

const lists = new Set<SignalList>();

/** Records what a viewer's signal list shows. Returns its removal. */
export function trackSignalList(list: SignalList) {
  lists.add(list);
  return () => { lists.delete(list); };
}

/** The groups hidden in this file's viewer, named by whichever side has fewer; nothing when all are shown. */
export function documentGroups(client: HostClient, path: string): ReturnType<DocumentGroups> {
  const list = [...lists].find(list => list.client === client && list.path === path);
  if (!list) return {};
  const ids = [...new Set(list.ids)];
  const hiddenGroups = ids.filter(id => list.hidden.has(id));
  if (!hiddenGroups.length) return {};
  const shownGroups = ids.filter(id => !list.hidden.has(id));
  const groups = hiddenGroups.length <= shownGroups.length ? { hiddenGroups } : { shownGroups };
  // A longer list would cost more of every message than it saves the assistant.
  return JSON.stringify(Object.values(groups)[0]).length > DOCUMENT_GROUPS_LIMIT ? {} : groups;
}
