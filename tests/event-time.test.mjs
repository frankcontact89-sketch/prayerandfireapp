import assert from "node:assert/strict";
import test from "node:test";
import { eventReminderDelay, formatEventTime } from "../src/lib/event-time.ts";

test("event dates respect the app language and the viewer’s local time zone", () => {
  const value = "2026-12-17T12:00:00Z";
  for (const [language, locale] of [["en", "en-US"], ["es", "es-US"], ["pt", "pt-BR"]]) {
    for (const timeZone of ["America/New_York", "America/Sao_Paulo", "Europe/Lisbon"]) {
      assert.equal(formatEventTime(value, language, timeZone), new Intl.DateTimeFormat(locale, {
        dateStyle: "medium", timeStyle: "long", timeZone,
      }).format(Date.parse(value)));
    }
  }
  const dstBefore = formatEventTime("2026-03-08T06:59:00Z", "en", "America/New_York");
  const dstAfter = formatEventTime("2026-03-08T07:01:00Z", "en", "America/New_York");
  assert.match(dstBefore, /1:59:00/);
  assert.match(dstAfter, /3:01:00/);
});

test("invalid, expired and overflowing event reminders are not scheduled", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  assert.equal(formatEventTime("invalid", "es"), null);
  assert.equal(eventReminderDelay("invalid", now), null);
  assert.equal(eventReminderDelay("2026-12-17T12:00:00Z", now), null);
  assert.equal(eventReminderDelay("2027-06-17T12:00:00Z", now), null);
  assert.equal(eventReminderDelay("2026-12-17T12:05:00Z", now), 1000);
  assert.equal(eventReminderDelay("2026-12-17T12:11:00Z", now), 60000);
});
