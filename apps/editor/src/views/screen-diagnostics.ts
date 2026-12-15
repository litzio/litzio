import { SCREEN_CHECK_LIMIT, SCREEN_MESSAGE_LIMIT, type ScreenCheck, type ScreenError, type ScreenReply } from "../../shared/screen-check.ts";

export type PendingScreenCheck = {
  request: ScreenCheck;
  finish(reply: ScreenReply): void;
  deadline: number;
};

/** One mounted tab and code revision, including its error boundary. */
export class ScreenDiagnostics {
  private errors: ScreenError[] = [];
  private loaded = false;
  private pending = 0;
  private changed?: () => void;

  record(error: ScreenError) {
    this.errors.push({ ...error, message: error.message.slice(0, SCREEN_MESSAGE_LIMIT) });
    if (this.errors.length > SCREEN_CHECK_LIMIT) this.errors.shift();
  }

  ready = () => {
    this.loaded = true;
    this.changed?.();
  };

  renderedError = (error: unknown) => {
    this.record({ kind: "render", message: String(error instanceof Error ? error.message : error) });
    this.ready();
  };

  listen(url: string, signal: AbortSignal) {
    // React may report an event handler error from its own dispatcher. Match a
    // stack frame, never an error message that merely mentions a module URL.
    const fromModule = (error: unknown) => error instanceof Error && typeof error.stack === "string" &&
      error.stack.split("\n").some(line => /^\s*at /.test(line) && line.includes(url + ":"));
    window.addEventListener("error", event => {
      if (event.filename === url || fromModule(event.error)) {
        this.record({ kind: "uncaught", message: event.error instanceof Error ? event.error.message : event.message });
      }
    }, { signal });
    window.addEventListener("unhandledrejection", event => {
      if (fromModule(event.reason)) this.record({ kind: "uncaught", message: event.reason.message });
    }, { signal });
  }

  async invoke(operation: string, call: () => Promise<unknown>, lifetime?: AbortSignal) {
    this.pending++;
    this.changed?.();
    try { return await call(); }
    catch (error) {
      if (lifetime?.aborted && (error === lifetime.reason || error instanceof DOMException && error.name === "AbortError")) throw error;
      this.record({ kind: "invoke", operation: String(operation).slice(0, SCREEN_MESSAGE_LIMIT),
        message: error instanceof ScreenInvokeError ? error.publicMessage : "Screen operation failed." });
      throw error;
    } finally {
      this.pending--;
      this.changed?.();
    }
  }

  observe(check: PendingScreenCheck) {
    let idle: ReturnType<typeof setTimeout> | undefined;
    const finish = (settled: boolean) => {
      stop();
      check.finish({ settled, errors: this.errors.slice() });
    };
    const limit = setTimeout(() => finish(false), Math.max(0, check.deadline - performance.now()));
    const stop = () => {
      clearTimeout(limit);
      clearTimeout(idle);
      this.changed = undefined;
    };
    this.changed = () => {
      clearTimeout(idle);
      if (this.loaded && !this.pending) idle = setTimeout(() => finish(true), 500);
    };
    this.changed();
    return stop;
  }
}

/** Capture only the Host's public text, before the plugin can decorate the exception. */
export class ScreenInvokeError extends Error {
  readonly publicMessage: string;
  constructor(message: string, code?: string) {
    super(message);
    this.publicMessage = code ? `${code}: ${message}` : message;
  }
}
