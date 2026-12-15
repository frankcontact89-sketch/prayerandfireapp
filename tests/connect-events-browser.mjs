// Run the full isolated web build. All non-fixture network requests are blocked.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");

test("Connect preserves official links and opens Events in the viewer’s time zone", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 667 }, timezoneId: "America/New_York", serviceWorkers: "block" });
    await page.clock.setFixedTime(new Date("2026-12-16T01:15:00Z")); // Still December 15 locally.
    const uid = "70000000-0000-4000-8000-000000000017";
    const user = { id: uid, email: "reading-fixture@example.invalid", aud: "authenticated", role: "authenticated" };
    const exp = Math.floor(Date.parse("2026-12-16T01:15:00Z")/1000) + 7200;
    const session = { user, access_token: "e30." + Buffer.from(JSON.stringify({ sub: uid, exp })).toString("base64url") + ".fixture", refresh_token: "fixture", expires_at: exp, expires_in: 7200, token_type: "bearer" };
    await page.addInitScript(session => {
      if (localStorage.getItem("sb-fixture-auth-token")) return;
      localStorage.setItem("sb-fixture-auth-token", JSON.stringify(session));
      localStorage.setItem("pf_bible_lang", "rvr");
      localStorage.setItem("pf_bible_last_app_lang", "es");
      localStorage.setItem("pf_bible_view", "verses");
      localStorage.setItem("pf_bible_book", "0");
      localStorage.setItem("pf_bible_chapter", "1");
      localStorage.setItem("pf_bible_verse", "0");
      window.fixtureLinks = [];
      window.open = (url) => { window.fixtureLinks.push(url); return null; };
    }, session);
    const events = [
      { id: "event-1", title: "Fixture Gathering", event_date: "2026-12-19T12:00:00Z", rsvp_count: 0 },
      { id: "event-2", title: "Fixture Unscheduled", event_date: "invalid", rsvp_count: 0 },
    ];
    await page.routeWebSocket("**/*", socket => socket.close());
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const key = url.pathname.split("/").pop();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,OPTIONS" };
      if (["OPTIONS","HEAD"].includes(route.request().method())) return route.fulfill({ status: 204, headers });
      let json = key === "user" ? user : key === "profiles" ? [{ id: uid, username: "Reading fixture", avatar_url: null }] : key === "events" ? events : [];
      if (Array.isArray(json) && route.request().headers().accept?.includes("vnd.pgrst.object")) json = json[0] ?? null;
      return route.fulfill({ status: 200, headers, json });
    });
    const button = name => page.getByRole("button", { name, exact: true }).first();
    const shown = locator => locator.waitFor({ timeout: 7000 }).catch(async error => {
      throw new Error(await page.locator("body").innerText(), { cause: error });
    });
    await page.goto(base);
    await button("Menu").click({ timeout: 7000 });
    await button("Connect").click({ timeout: 7000 });
    await button("Official Website").click({ timeout: 7000 });
    await button("Email Ministry").click({ timeout: 7000 });
    assert.deepEqual(await page.evaluate(() => window.fixtureLinks), [
      "https://prayerandfire.org",
      "mailto:prayerandfireglobal@gmail.com?subject=Contact%20Prayer%20%26%20Fire",
    ]);
    await button("Events").click({ timeout: 7000 });
    await shown(page.getByRole("heading", { name: "Fixture Gathering" }));
    assert.match((await page.locator("time").innerText()), /7:00:00/);
    await shown(page.getByText("Time to be confirmed", { exact: true }));
    assert.equal(await page.getByRole("button", { name: "Set Reminder", exact: true }).count(), 1);
    await button("Back").click({ timeout: 7000 });
    await shown(button("Official Website"));
  } finally { await browser.close(); }
});
