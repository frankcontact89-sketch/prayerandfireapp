const MAX_TIMER_DELAY = 2_147_483_647;

export function eventTime(value: string) {
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? millis : null;
}

export function formatEventTime(value: string, language: string, timeZone?: string) {
  const millis = eventTime(value);
  if (millis === null) return null;
  const locale = language === "es" ? "es-US" : language === "pt" ? "pt-BR" : "en-US";
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium", timeStyle: "long", timeZone,
  }).format(millis);
}

export function eventReminderDelay(value: string, now: number) {
  const millis = eventTime(value);
  if (millis === null || millis <= now) return null;
  const delay = Math.max(millis - now - 10 * 60 * 1000, 1000);
  return delay <= MAX_TIMER_DELAY ? delay : null;
}

/** Convert an instant to the local minute shown by a datetime-local input. */
export function eventDateTimeInput(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

type LocalEventResult =
  | { status: "valid"; iso: string }
  | { status: "invalid" | "skipped" | "ambiguous" };

/** A new local time must identify one instant, including around offset changes. */
export function parseLocalEventDateTime(input: string): LocalEventResult {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input)) return { status: "invalid" };
  const date = new Date(input);
  if (!Number.isFinite(date.getTime())) return { status: "invalid" };
  if (eventDateTimeInput(date) !== input) return { status: "skipped" };
  const millis = date.getTime();
  const offset = date.getTimezoneOffset();
  const day = 86_400_000;
  for (const neighbor of [millis - day, millis + day]) {
    const alternativeOffset = new Date(neighbor).getTimezoneOffset();
    const delta = alternativeOffset - offset;
    if (delta && eventDateTimeInput(new Date(millis + delta * 60_000)) === input) {
      return { status: "ambiguous" };
    }
  }
  return { status: "valid", iso: date.toISOString() };
}
