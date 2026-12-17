// Run the full isolated web build. All non-fixture network requests are blocked.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");

test("Profile controls keep contrast in the institutional theme; only Bible can change reading appearance", async () => {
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
      localStorage.setItem("pf_dark_mode", "false");
    }, session);
    await page.routeWebSocket("**/*", socket => socket.close());
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const key = url.pathname.split("/").pop();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,OPTIONS" };
      if (["OPTIONS","HEAD"].includes(route.request().method())) return route.fulfill({ status: 204, headers });
      if (key === "profiles") assert.doesNotMatch(url.searchParams.get("select") ?? "", /email|\*/);
      let json = key === "user" ? user : key === "profiles" ? [{ id: uid, username: "Reading fixture", avatar_url: null, email:"third-party-probe@example.invalid" }] : [];
      if (Array.isArray(json) && route.request().headers().accept?.includes("vnd.pgrst.object")) json = json[0] ?? null;
      return route.fulfill({ status: 200, headers, json });
    });
    const button = name => page.getByRole("button", { name, exact: true }).first();
    const shown = locator => locator.waitFor({ timeout: 7000 }).catch(async error => {
      throw new Error(await page.locator("body").innerText(), { cause: error });
    });
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(base);
    await button("Profile").click({ timeout: 7000 });
    const appearance = page.getByRole("switch", { name: "Dark mode", exact: true });
    assert.equal(await appearance.count(),0);
    await shown(page.getByRole("button",{name:/^Language EN$/i}));
    await shown(page.getByText(user.email));
    assert.doesNotMatch(await page.locator("body").innerText(), /third-party-probe/);
    await page.getByRole("button", { name: /^Phone & privacy/ }).click({ timeout: 7000 });
    const colorContrast = async locator => locator.evaluate(element => {
      function rgb(color) { return color.match(/[0-9.]+/g)?.slice(0, 3).map(Number); }
      function luminance(values) {
        return values.map(n => n / 255).map(n => n <= 0.04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
          .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
      }
      const effective = [0, 0, 0];
      const layers = [];
      for (let node = element; node; node = node.parentElement) {
        const background = getComputedStyle(node).backgroundColor;
        const channels = background.match(/[0-9.]+/g)?.map(Number);
        if (channels?.length >= 3) layers.push(channels);
      }
      for (const [r,g,b,a=1] of layers.reverse()) [r,g,b].forEach((c,i)=>{effective[i]=c*a+effective[i]*(1-a);});
      const fg = luminance(rgb(getComputedStyle(element).color)), bg = luminance(effective);
      return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
    });
    assert.equal(await page.locator("html").evaluate(e=>e.classList.contains("dark")),true);
    for (const label of ["Phone & privacy", "Private number", "Find me by phone", "Notifications", "Privacy"]) {
      const locator = page.getByText(label,{exact:true}).first();
      await shown(locator);
      assert.ok(await colorContrast(locator)>=4.5,label);
    }
    assert.equal(await page.locator("body").evaluate(e=>e.scrollWidth<=innerWidth),true);
    await button("Holy Bible").click();
    const light = button("Light Mode");
    await light.click({timeout:7000});
    await shown(button("Dark Mode"));
    assert.equal(await page.evaluate(()=>localStorage.getItem("pf_bible_mode")),"day");
    assert.equal(await page.locator("html").evaluate(e=>e.classList.contains("dark")),true);
    await button("Dark Mode").click();
    await shown(light);
    assert.equal(await page.evaluate(()=>localStorage.getItem("pf_bible_mode")),"night");
  } finally { await browser.close(); }
});
