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
