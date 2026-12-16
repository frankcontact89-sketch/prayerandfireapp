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

test("admin event input rejects repeated and nonexistent local times but converts unique times", async () => {
  const { eventDateTimeInput, parseLocalEventDateTime } = await import("../src/lib/event-time.ts");
  const before = process.env.TZ;
  const withZone = (zone, fn) => {
    try { process.env.TZ = zone; return fn(); }
    finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
  };
  withZone("America/New_York", () => {
    assert.equal(eventDateTimeInput("2026-12-15T23:30:45Z"), "2026-12-15T18:30");
    assert.deepEqual(parseLocalEventDateTime("2026-12-15T19:30"), {status:"valid",iso:"2026-12-16T00:30:00.000Z"});
    assert.equal(parseLocalEventDateTime("2026-03-08T02:30").status,"skipped");
    assert.equal(parseLocalEventDateTime("2026-11-01T01:30").status,"ambiguous");
    assert.equal(parseLocalEventDateTime("2026-12-15T23:30Z").status,"invalid");
  });
  withZone("America/Sao_Paulo", () => {
    assert.deepEqual(parseLocalEventDateTime("2026-12-15T19:30"), {status:"valid",iso:"2026-12-15T22:30:00.000Z"});
  });
  withZone("Australia/Lord_Howe", () => {
    assert.equal(parseLocalEventDateTime("2026-04-05T01:45").status,"ambiguous");
    assert.equal(parseLocalEventDateTime("2026-10-04T02:15").status,"skipped");
  });
});
