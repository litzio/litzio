export const SCREEN_CHECK_RESULT_ROUTE = "/api/screen-check-result";
export const SCREEN_CHECK_LIMIT = 20;
export const SCREEN_MESSAGE_LIMIT = 2_000;

export type ScreenCheck = { id: string; plugin: string; screen: string; revision: string; file?: string; capture?: boolean };
export type ScreenError = { message: string } & (
  | { kind: "load" | "render" | "uncaught" }
  | { kind: "invoke"; operation: string }
);
export const SCREEN_CAPTURE_EDGE = 2_000;
export const SCREEN_CAPTURE_BASE64_LIMIT = 8 * 1024 * 1024;
export type ScreenImage = { png: string; width: number; height: number };
export type ScreenCapture = (ScreenImage & { theme: "light" | "dark" }) |
  { unavailable: "not_desktop" | "obscured" | "capture_failed" | "too_large"; message: string };

export function captureTooLarge(): ScreenCapture {
  return { unavailable: "too_large", message: "The screen capture exceeds the response size limit." };
}

export type ScreenObservation = { capture?: ScreenCapture; settled: boolean; errors: ScreenError[] };
export type ScreenRefusal = { code: "window_refused" | "screen_detached" | "screen_unavailable"; error: string };
export type ScreenReply = ScreenObservation | ScreenRefusal;
