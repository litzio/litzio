import { i18n } from "./i18n.ts";

/** A moment in the screen's language: only the time today, otherwise the date and time. */
export function formatDateTime(value: Date) {
  const today = value.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(i18n.language, { dateStyle: today ? undefined : "medium", timeStyle: "short" }).format(value);
}
