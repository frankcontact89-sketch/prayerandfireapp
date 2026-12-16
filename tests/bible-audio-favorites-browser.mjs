// Run the full isolated web build. All non-fixture network requests are blocked.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");

for (const scenario of ["audio error and recovery", "audio API missing", "audio follows Bible translation", "Bible favorites"]) test(scenario, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 667 }, locale: "pt-BR", timezoneId: "America/New_York", serviceWorkers: "block" });
    await page.clock.setFixedTime(new Date("2026-12-16T01:15:00Z")); // Still December 15 locally.
    const uid = "70000000-0000-4000-8000-000000000017";
    const user = { id: uid, email: "reading-fixture@example.invalid", aud: "authenticated", role: "authenticated" };
    let activeUser = user;
    const legacy = JSON.stringify([{translation:"rvr",book:"Legacy marker",chapter:2,verse:3,text:"Unassigned fixture favorite"}]);
    const exp = Math.floor(Date.parse("2026-12-16T01:15:00Z")/1000) + 7200;
    const session = { user, access_token: "e30." + Buffer.from(JSON.stringify({ sub: uid, exp })).toString("base64url") + ".fixture", refresh_token: "fixture", expires_at: exp, expires_in: 7200, token_type: "bearer" };
    await page.addInitScript(({session, legacy}) => {
      if (localStorage.getItem("sb-fixture-auth-token")) return;
      localStorage.setItem("sb-fixture-auth-token", JSON.stringify(session));
      localStorage.setItem("pf_bible_favorites", legacy);
      localStorage.setItem("pf_bible_lang", "rvr");
      localStorage.setItem("pf_bible_last_app_lang", "es");
      localStorage.setItem("pf_bible_view", "verses");
      localStorage.setItem("pf_bible_book", "0");
      localStorage.setItem("pf_bible_chapter", "1");
      localStorage.setItem("pf_bible_verse", "0");
    }, {session, legacy});
    const verses = [0,1].map(n => ({ text_en: "Daily EN " + n, ref_en: "Ref " + n, text_es: "Diario ES " + n, ref_es: "Ref " + n, text_pt: "Diário PT " + n, ref_pt: "Ref " + n }));
    await page.routeWebSocket("**/*", socket => socket.close());
    const sideEffects = [];
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const key = url.pathname.split("/").pop();
      if(url.pathname.includes("/functions/")||route.request().method()==="POST"&&/voice|prayer|push/.test(key))sideEffects.push(key);
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,OPTIONS" };
      if (["OPTIONS","HEAD"].includes(route.request().method())) return route.fulfill({ status: 204, headers });
      let json = key === "user" ? activeUser : key === "profiles" ? [{ id: activeUser.id, username: "Reading fixture", avatar_url: null }] : key === "verses" ? verses : [];
      if (Array.isArray(json) && route.request().headers().accept?.includes("vnd.pgrst.object")) json = json[0] ?? null;
      return route.fulfill({ status: 200, headers, json });
    });
    const button = name => page.getByRole("button", { name, exact: true }).first();
    const shown = locator => locator.waitFor({ timeout: 7000 }).catch(async error => {
      throw new Error(await page.locator("body").innerText(), { cause: error });
    });
    await page.addInitScript(scenario => {
      if (scenario === "audio API missing") {
        Object.defineProperty(window, "speechSynthesis", { configurable: true, value: undefined });
        return;
      }
      const requests = [];
      window.fixtureSpeech = {
        requests,
        fail: scenario !== "audio follows Bible translation",
        voices: [{ name: "Samantha", lang: "en-US" }],
      };
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
        getVoices: () => scenario === "audio follows Bible translation" ? window.fixtureSpeech.voices : [],
        speak: u => {
          requests.push(u);
          if (window.fixtureSpeech.fail) queueMicrotask(() => u.onerror({ error: "voice-unavailable" }));
        },
        cancel: () => {
          const last = requests.at(-1);
          if (last) setTimeout(() => last.onerror({ error: "canceled" }), 0);
        },
      } });
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    }, scenario);
    await page.goto(base);
    await shown(button("Holy Bible"));
    await button("Holy Bible").click();
    await shown(page.getByRole("heading", { name: "Génesis 2", exact: true }));
    if (scenario === "audio follows Bible translation") {
      const play = async () => {
        await button("Menu").click();
        await button("Audio Bible").click();
        await button("Play Current Chapter").click();
        await shown(button("Stop Audio"));
        return page.evaluate(() => {
          const u = window.fixtureSpeech.requests.at(-1);
          return [u.lang, u.voice?.name ?? null];
        });
      };
      const reading = await play();
      assert.deepEqual(reading, ["es-ES", null], "an English voice must not override the Spanish utterance");
      await button("Stop Audio").click();
      await page.mouse.click(8, 8); // Dismiss the reading settings sheet.
      await page.getByRole("heading", { name: "Reading Settings", exact: true }).waitFor({ state: "hidden" });
      await button("Menu").click();
      await button("Bible Translation · RVR").click();
      await button("Português | Almeida").click();
      await shown(page.getByRole("heading", { name: "Gênesis 2", exact: true }));
      await page.evaluate(() => window.fixtureSpeech.voices.push(
        { name: "Joana", lang: "pt-PT" },
        { name: "Francisca", lang: "pt-BR" },
      ));
      assert.deepEqual(await play(), ["pt-BR", "Francisca"], "prefer the matching regional voice regardless of load order");
      assert.equal(await page.locator("html").getAttribute("lang"), "en");
    } else if (scenario.startsWith("audio")) {
      await button("Menu").click();
      await button("Audio Bible").click();
      await button("Play Current Chapter").click();
      await shown(page.getByRole("status").filter({hasText:"Audio reading is not available on this device."}));
      if (scenario === "audio API missing") {
        await shown(button("Play Current Chapter"));
        await shown(page.getByRole("heading", { name: "Génesis 2", exact: true }));
        return;
      }
      await page.evaluate(() => { window.fixtureSpeech.fail = false; });
      await button("Play Current Chapter").click();
      await shown(button("Stop Audio"));
      await page.waitForFunction(() => window.fixtureSpeech.requests.length === 2);
      assert.deepEqual(await page.evaluate(() => window.fixtureSpeech.requests.map(u => [u.lang, u.text])), await page.evaluate(() => {
        const one = window.fixtureSpeech.requests[0];
        return [["es-ES",one.text],["es-ES",one.text]];
      }));
      assert.equal(await page.getByText("Audio reading is not available on this device.").count(), 0);
      await button("Stop Audio").click();
      await shown(button("Play Current Chapter"));
      await page.evaluate(() => window.fixtureSpeech.requests.at(-1).onend());
      assert.equal(await page.evaluate(() => window.fixtureSpeech.requests.length), 2);
    } else {
      const select = async (...values) => {
        for (const n of values) await page.locator("p > sup").getByText(String(n), {exact:true}).first().click();
        await button("Favorite").click();
      };
      const saved = (account = uid) => page.evaluate(id => JSON.parse(localStorage.getItem("pf_bible_favorites:account:" + id) || "[]").map(v => [v.translation,v.chapter,v.verse]).sort(), account);
      const menuAction = async (name) => { await button("Menu").click(); await button(name).click(); };
      const switchTo = async (next) => {
        activeUser = next.user;
        await page.evaluate(next => {
          localStorage.setItem("sb-fixture-auth-token", JSON.stringify(next));
          localStorage.setItem("pf_bible_view", "verses");
        }, next);
        await page.reload();
        await button("Holy Bible").click();
        await shown(page.getByRole("heading", { name: /G[éeê]nesis 2/i }));
      };
      await select(1,2);
      assert.deepEqual(await saved(), [["rvr",2,1],["rvr",2,2]], "multi-select retains both verses");
      await button("Menu").click();
      await button("Bible Translation · RVR").click();
      await button("Português | Almeida").click();
      await shown(page.getByRole("heading", { name: "Gênesis 2", exact: true }));
      await select(1);
      await page.reload();
      await button("Holy Bible").click();
      await shown(page.getByRole("heading", { name: "Gênesis 2", exact: true }));
      assert.deepEqual(await saved(), [["aa",2,1],["rvr",2,1],["rvr",2,2]]);
      await select(1);
      assert.deepEqual(await saved(), [["rvr",2,1],["rvr",2,2]], "removing Portuguese verse preserves Spanish equivalents");
      assert.equal(await page.locator("html").getAttribute("lang"), "en");
      await menuAction("Save chapter");
      assert.deepEqual(await saved(), [["aa",2,null],["rvr",2,1],["rvr",2,2]]);
      await menuAction("Favorites");
      await shown(page.getByText(/Earlier favorites are still stored/));
      assert.equal(await page.getByText("Unassigned fixture favorite",{exact:true}).count(),0);
      await button("Open chapter").click();
      await shown(page.getByRole("heading", { name:"Gênesis 2", exact:true }));
      const other = "70000000-0000-4000-8000-000000000018";
      await switchTo({...session,user:{...user,id:other},access_token:"e30." + Buffer.from(JSON.stringify({sub:other,exp})).toString("base64url") + ".fixture"});
      await menuAction("Favorites");
      assert.equal(await button("Open chapter").count(),0,"account B cannot see a chapter saved by A");
      assert.equal(await page.getByRole("button", {name:"Remove from Bible favorites"}).count(),0,"account B cannot see A verses");
      await switchTo({...session,user:{...user,id:other},access_token:"e30." + Buffer.from(JSON.stringify({sub:other,exp})).toString("base64url") + ".fixture"});
      await select(1);
      assert.deepEqual(await saved(other), [["aa",2,1]]);
      await switchTo(session);
      await menuAction("Favorites");
      await shown(button("Open chapter"));
      assert.deepEqual(await saved(), [["aa",2,null],["rvr",2,1],["rvr",2,2]]);
      assert.equal(await page.evaluate(() => localStorage.getItem("pf_bible_favorites")),legacy,"legacy bytes remain unchanged");
    }
  } finally { await browser.close(); }
});
