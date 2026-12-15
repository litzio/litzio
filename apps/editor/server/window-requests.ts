import {
  SCREEN_CAPTURE_BASE64_LIMIT, SCREEN_CAPTURE_EDGE, SCREEN_CHECK_LIMIT, SCREEN_MESSAGE_LIMIT,
  captureTooLarge, type ScreenCapture, type ScreenCheck, type ScreenReply,
} from "../shared/screen-check.ts";
import path from "node:path";
import type { OpenFileReceipt } from "../shared/open-file.ts";

// Background browser tabs can throttle the Explorer polling interval to one minute.
const WINDOW_LEASE_MS = 90_000;
const validWindowId = (value: unknown): value is string => typeof value === "string" && /^[0-9]+(?:-[0-9]+){3}$/.test(value) && value.length <= 43;

type OpenRoot = { path: string; id: string };
type WindowScope = {
  roots: OpenRoot[];
  observedAt: number;
  visibleAt: number;
  fileObservedAt: number;
  fileVisibleAt: number;
  pending: { receipt: OpenFileReceipt; expiresAt: number; root: OpenRoot }[];
  check?: { request: ScreenCheck; delivered: boolean; expiresAt: number; finish(reply?: ScreenReply): void };
};

function validReply(reply: any): reply is ScreenReply {
  if (!reply || typeof reply !== "object") return false;
  if ("code" in reply) return ["window_refused", "screen_detached", "screen_unavailable"].includes(reply.code) &&
    typeof reply.error === "string" && !!reply.error && reply.error.length <= SCREEN_MESSAGE_LIMIT;
  return typeof reply.settled === "boolean" && Array.isArray(reply.errors) && reply.errors.length <= SCREEN_CHECK_LIMIT &&
    reply.errors.every((item: any) => typeof item?.message === "string" && item.message.length <= SCREEN_MESSAGE_LIMIT &&
      (item.kind === "invoke" ? typeof item.operation === "string" && item.operation.length <= SCREEN_MESSAGE_LIMIT :
        ["load", "render", "uncaught"].includes(item.kind)));
}

// A missing or malformed image must not discard a completed observation.
function screenCapture(value?: ScreenCapture): ScreenCapture {
  if (value && typeof value === "object" && "unavailable" in value && ["not_desktop", "obscured", "capture_failed", "too_large"].includes(value.unavailable)
      && typeof value.message === "string") return { unavailable: value.unavailable, message: value.message.slice(0, SCREEN_MESSAGE_LIMIT) };
  if (value && typeof value === "object" && "png" in value && typeof value.png === "string") {
    const { png, width, height, theme } = value;
    if (png.length > SCREEN_CAPTURE_BASE64_LIMIT) return captureTooLarge();
    if (png.startsWith("iVBORw0KGgo") && [width, height].every(n => Number.isInteger(n) && n > 0 && n <= SCREEN_CAPTURE_EDGE)
        && (theme === "light" || theme === "dark")) return { png, width, height, theme };
  }
  return { unavailable: "capture_failed", message: "No valid screen capture was received." };
}

export function createWindowRequests(now: () => number) {
  const windows = new Map<string, WindowScope>();

  function prune() {
    const time = now();
    for (const [id, window] of windows) {
      if (window.check && window.check.expiresAt <= time) window.check.finish();
      if (time - window.fileObservedAt >= WINDOW_LEASE_MS) {
        window.roots = [];
        window.fileVisibleAt = -Infinity;
      }
      if (time - window.observedAt >= WINDOW_LEASE_MS) windows.delete(id);
      else window.pending = window.pending.filter(item => item.expiresAt > time);
    }
  }

  function observe(id: unknown, take: boolean): WindowScope {
    if (!validWindowId(id)) throw new Error("Invalid open window scope.");
    prune();
    const time = now();
    const window: WindowScope = windows.get(id) ?? { roots: [], pending: [], visibleAt: -Infinity, observedAt: time, fileObservedAt: -Infinity, fileVisibleAt: -Infinity };
    window.observedAt = time;
    if (take) window.visibleAt = time;
    windows.set(id, window);
    return window;
  }

  function poll(id: unknown, roots: unknown, take: boolean): OpenFileReceipt[] {
    if (!Array.isArray(roots) || !roots.every(root => root && typeof root.path === "string" &&
      path.isAbsolute(root.path) && typeof root.id === "string" && /^[a-f0-9]{64}$/.test(root.id))) throw new Error("Invalid open window scope.");
    const window = observe(id, take);
    window.roots = roots;
    window.fileObservedAt = now();
    if (take) window.fileVisibleAt = window.visibleAt;
    window.pending = window.pending.filter(item => roots.some(root => root.path === item.root.path && root.id === item.root.id));
    return take ? window.pending.splice(0).map(item => item.receipt) : [];
  }

  function pollScreen(id: unknown, take: boolean) {
    const { check } = observe(id, take);
    if (!take || !check || check.delivered) return;
    check.delivered = true;
    return check.request;
  }

  function select(kind: "file" | "screen", submissionId: string | undefined, submissionWindow: (id: string) => string | undefined) {
    prune();
    // A catalog poll by a folderless window must not divert a file open from the Explorer.
    const eligible = (window: WindowScope) => kind === "screen" || now() - window.fileObservedAt < WINDOW_LEASE_MS;
    if (submissionId !== undefined) {
      const window = windows.get(submissionWindow(submissionId) ?? "");
      return window && eligible(window) ? window : undefined;
    }
    const visible = kind === "screen" ? "visibleAt" : "fileVisibleAt";
    return [...windows.values()].filter(eligible).sort((a, b) => b[visible] - a[visible])[0];
  }

  function checkScreen(window: WindowScope, request: ScreenCheck) {
    if (window.check) return;
    return new Promise<ScreenReply | undefined>(resolve => {
      const timeout = 25_000;
      const timer = setTimeout(() => finish(), timeout);
      function finish(reply?: ScreenReply) {
        clearTimeout(timer);
        delete window.check;
        resolve(reply);
      }
      window.check = { request, delivered: false, expiresAt: now() + timeout, finish };
    });
  }

  function respond(input: unknown) {
    if (!input || typeof input !== "object") return false;
    const { windowId, id, revision, reply } = input as Record<string, unknown>;
    prune();
    const check = validWindowId(windowId) && windows.get(windowId)?.check;
    if (!check || !check.delivered || check.request.id !== id || check.request.revision !== revision || !validReply(reply)) return false;
    if ("code" in reply) check.finish({ code: reply.code, error: reply.error });
    else check.finish({ settled: reply.settled,
      ...(check.request.capture ? { capture: screenCapture(reply.capture) } : {}),
      errors: reply.errors.map(item => item.kind === "invoke"
      ? { kind: item.kind, message: item.message, operation: item.operation } : { kind: item.kind, message: item.message }) });
    return true;
  }

  function finishScreenChecks() {
    for (const window of windows.values()) window.check?.finish();
  }

  return { poll, select, pollScreen, checkScreen, respond, finishScreenChecks };
}
