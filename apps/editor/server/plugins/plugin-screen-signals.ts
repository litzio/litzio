import { randomUUID } from "node:crypto";
import type { HostScreenSignal } from "../../shared/screen-signals.ts";

const MAX_SIGNALS = 8;
const SIGNAL_TTL_MS = 15_000;

/** One bounded, independently readable stream per committed plugin activation. */
export function createPluginScreenSignals(plugin: string, revision: string, now = Date.now) {
  const activation = randomUUID();
  let sequence = 0;
  let recent: HostScreenSignal[] = [];
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const prune = (time: number) => { recent = recent.filter(signal => time - signal.postedAt < SIGNAL_TTL_MS); };
  function expire(time = now()) {
    clearTimeout(expiry);
    prune(time);
    const oldest = recent[0];
    expiry = oldest ? setTimeout(expire, Math.min(SIGNAL_TTL_MS, oldest.postedAt + SIGNAL_TTL_MS - time)).unref() : undefined;
  }
  return {
    post(json: string) {
      const postedAt = now();
      recent.push({ plugin, revision, cursor: `${activation}:${++sequence}`, postedAt, json });
      if (recent.length > MAX_SIGNALS) recent.shift();
      expire(postedAt);
    },
    read(after?: string) {
      prune(now());
      return recent.slice(recent.findIndex(signal => signal.cursor === after) + 1);
    },
    clear() {
      clearTimeout(expiry);
      expiry = undefined;
      recent = [];
    },
  };
}
