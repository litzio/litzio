import type { AssistantFileGroups } from "../../shared/assistant.ts";
import { DOCUMENT_GROUPS_LIMIT } from "../../shared/assistant-limits.ts";
import { sameHostAddress, type HostClient } from "../host-client.ts";
import { openTabSpelling } from "../views/screen-path.ts";

/** A group's name, or its number in the file when the reader gives no name. */
export type GroupId = string | number;
/** Reads the groups hidden in the viewers of a message's document and references when it is sent. */
export type MessageGroups = (references: string[]) => { document: AssistantFileGroups; references: AssistantFileGroups[] };
type SignalList = { client: HostClient; path: string; ids: GroupId[]; hidden: ReadonlySet<GroupId> };

const lists = new Set<SignalList>();

/** Records what a viewer's signal list shows. Returns its removal. */
export function trackSignalList(list: SignalList) {
  lists.add(list);
  return () => { lists.delete(list); };
}

/** The groups hidden in this file's viewer, named by whichever side has fewer; nothing when all are shown. */
function fileGroups(client: HostClient, path: string, limit: number): AssistantFileGroups {
  const list = [...lists].find(list => sameHostAddress(list.client, client) && sameFile(list.path, path));
  if (!list) return {};
  const ids = [...new Set(list.ids)];
  const hiddenGroups = ids.filter(id => list.hidden.has(id));
  if (!hiddenGroups.length) return {};
  const shownGroups = ids.filter(id => !list.hidden.has(id));
  const groups = hiddenGroups.length <= shownGroups.length ? { hiddenGroups } : { shownGroups };
  // A longer list would cost more of every message than it saves the assistant.
  return groupsLength(groups) > limit ? {} : groups;
}

const sameFile = (a: string, b: string) => openTabSpelling(a, [b]) === b;
const groupsLength = (groups: AssistantFileGroups) => JSON.stringify(Object.values(groups)[0])?.length ?? 0;

/** `document` is the active viewer's file. A list that no longer fits the message's limit is left out. */
export function messageGroups(client: HostClient, document: string | undefined, references: string[]): ReturnType<MessageGroups> {
  let left: number = DOCUMENT_GROUPS_LIMIT;
  const read = (path: string) => {
    const groups = fileGroups(client, path, left);
    left -= groupsLength(groups);
    return groups;
  };
  return { document: document ? read(document) : {},
    references: references.map(path => document && sameFile(document, path) ? {} : read(path)) };
}
