import { i18n } from "./i18n.ts";

/** A moment in the screen's language: only the time today, otherwise the date and time. */
export function formatDateTime(value: Date) {
  const today = value.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(i18n.language, { dateStyle: today ? undefined : "medium", timeStyle: "short" }).format(value);
}

export function formatDate(value: Date) {
  return new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(value);
}

/** Difference between local calendar dates, regardless of time of day or daylight saving changes. */
export function daysUntil(value: Date, now = new Date()) {
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return (day(value) - day(now)) / 86_400_000;
}
