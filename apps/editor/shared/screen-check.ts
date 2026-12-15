export const SCREEN_CHECK_RESULT_ROUTE = "/api/screen-check-result";
export const SCREEN_CHECK_LIMIT = 20;
export const SCREEN_MESSAGE_LIMIT = 2_000;

export type ScreenCheck = { id: string; plugin: string; screen: string; revision: string; file?: string };
export type ScreenError = { message: string } & (
  | { kind: "load" | "render" | "uncaught" }
  | { kind: "invoke"; operation: string }
);
export type ScreenObservation = { settled: boolean; errors: ScreenError[] };
export type ScreenRefusal = { code: "window_refused" | "screen_detached" | "screen_unavailable"; error: string };
export type ScreenReply = ScreenObservation | ScreenRefusal;
