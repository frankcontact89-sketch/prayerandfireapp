// Run the built Prayers profile locally with Playwright Chromium. All backend traffic
// is intercepted before navigation; only this test's synthetic pins are substituted.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");
const fixture = {
  owner: "10000000-0000-4000-8000-000000000001", guest: "10000000-0000-4000-8000-000000000002",
  room: "10000000-0000-4000-8000-000000000010", email: "fixture@example.invalid",
};
const pins = Object.fromEntries([...readFileSync(new URL("../src/lib/prayers-internal.ts", import.meta.url), "utf8")
  .matchAll(/^  (room|owner|guest|email): "([a-f0-9]{64})",$/gm)].map(([, k, v]) => [k, v]));
assert.equal(Object.keys(pins).length, 4);
const sha = s => createHash("sha256").update(s).digest("hex");
const origin = "https://xikmhnulxksadgvzajdk.supabase.co";
const user = { id: fixture.owner, email: fixture.email, aud: "authenticated", role: "authenticated" };
const session = { access_token: ["e30", Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join("."), refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, user };

test("controlled build signs in only the owner; exact private room survives language changes; outsiders fail closed", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  try {
    const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
    const calls = { auth: 0, joins: 0, leaves: 0, rooms: 0, unexpected: [] };
    const debug = [];
    const initialMicStates = [];
    const sentReactions = [];
    let roomSocket;
    await page.addInitScript(() => {
      window.fixtureMicrophoneRequests = 0;
      window.fixtureOnline = true;
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.fixtureOnline });
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true, value: () => {
          window.fixtureMicrophoneRequests++;
          return Promise.reject(new Error("Microphone must stay off while reacting"));
        },
      });
    });
    page.on("pageerror", e => debug.push(e.message));
    page.on("console", m => { if (m.type() === "error" || m.type() === "warning") debug.push(m.text()); });
    let invalidRoster = false;
    let denyRoom = false;
    await page.routeWebSocket("**/*", socket => {
      assert.equal(new URL(socket.url()).hostname, new URL(origin).hostname, "no other realtime backend");
      socket.onMessage(message => {
        if (typeof message !== "string") return;
        const raw = JSON.parse(message);
        const array = Array.isArray(raw);
        const [joinRef, ref, topic, event, data] = array ? raw : [raw.join_ref, raw.ref, raw.topic, raw.event, raw.payload];
        if (event === "phx_join") {
          assert.equal(topic, "realtime:voice-room:" + fixture.room);
          calls.joins++;
          roomSocket = (kind, body) => socket.send(JSON.stringify(array ? [ref, null, topic, kind, body] : { join_ref: ref, ref: null, topic, event: kind, payload: body }));
        }
        if (event === "broadcast" && data?.event === "reaction") sentReactions.push(data.payload);
        if (event === "presence" && topic === "realtime:voice-room:" + fixture.room && data?.event === "track") initialMicStates.push(data.payload?.muted);
        if (event === "phx_leave") calls.leaves++;
        if (!ref) return;
        const payload = event === "phx_join" && denyRoom
          ? { status: "error", response: { reason: "permission denied" } }
          : { status: "ok", response: {} };
        socket.send(JSON.stringify(array ? [joinRef, ref, topic, "phx_reply", payload] : { join_ref: joinRef, ref, topic, event: "phx_reply", payload }));
      });
    });
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) {
        if (/\/assets\/PrayersInternal-.*\.js$/.test(url.pathname)) {
          const response = await route.fetch();
          let code = await response.text();
          for (const [key, hash] of Object.entries(pins)) {
            assert.ok(code.includes(hash), "compiled scope pin is absent");
            code = code.replaceAll(hash, sha(fixture[key]));
          }
          return route.fulfill({ response, body: code });
        }
        return route.continue();
      }
      if (url.origin !== origin) return route.abort();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
      const method = route.request().method();
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      const json = data => route.fulfill({ status: 200, headers, json: data });
      switch (method + " " + url.pathname) {
        case "POST /auth/v1/token":
          calls.auth++;
          assert.equal(route.request().postDataJSON().email, fixture.email, "no request for any other account");
          return json(session);
        case "GET /auth/v1/user": return json(user);
        case "POST /auth/v1/logout": return route.fulfill({ status: 204, headers });
        case "GET /rest/v1/community_groups":
          calls.rooms++;
          assert.equal(url.searchParams.get("name"), "eq.Prayers");
          return json([{ id: fixture.room, name: "Prayers" }]);
        case "GET /rest/v1/community_group_members":
          assert.equal(url.searchParams.get("group_id"), "eq." + fixture.room);
          return json([{ user_id: fixture.owner }, { user_id: fixture.guest }, ...(invalidRoster ? [{ user_id: "other" }] : [])]);
        case "GET /rest/v1/community_blocks":
        case "GET /rest/v1/profiles": return json([]);
        case "POST /rest/v1/rpc/prayer_room_controls":
          assert.equal(route.request().postDataJSON()._room, fixture.room);
          return json({ admin: false, moderator: false, removed_users: [] });
        default: calls.unexpected.push(method + " " + url.pathname); return route.abort();
      }
    });
    const button = name => page.getByRole("button", { name, exact: true }).first();
    const signIn = async email => {
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill("synthetic-password");
      await button("Sign in").click();
    };
    const shown = locator => locator.waitFor({ state: "visible", timeout: 5000 }).catch(async error => {
      throw new Error((await page.locator("body").innerText()) + "\n" + JSON.stringify(calls) + "\n" + debug.join("\n"), { cause: error });
    });
    await page.goto(base + "/community?invite=outside");
    const assertReadable = async element => {
      const ratio = await element.evaluate(el => {
        const color = v => v.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(Number);
        const luma = v => color(v).map(n => n/255).map(n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4)
          .reduce((a, v, k) => a + v * [.2126, .7152, .0722][k], 0);
        const style = getComputedStyle(el);
        const x = luma(style.color), y = luma(style.backgroundColor);
        return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
      });
      assert.ok(ratio >= 4.5, "text and surface contrast must be at least 4.5:1");
    };
    await shown(button("Sign in"));
    for (const mode of ["dark", "light"]) {
      await page.emulateMedia({ colorScheme: mode });
      await page.waitForFunction(mode => document.documentElement.classList.contains(mode), mode);
      await assertReadable(page.locator("main"));
    }
    await signIn("third@example.invalid");
    await shown(page.getByRole("alert"));
    assert.equal(calls.auth, 0);
    await signIn(fixture.email);
    await shown(button("Open without notifying"));
    assert.equal(calls.auth, 1);
    assert.equal(calls.rooms, 1);
    assert.equal(calls.joins, 0, "no auto-join from a path or invite");
    await button("Open without notifying").click();
    await shown(button("Minimize call"));
    await shown(page.getByText("Prayer in progress", { exact: true }));
    for (const [label, language, panelName, sectionNames, phrase] of [
      ["Interface language", "en", "Reactions", ["Personal reactions", "Christian expressions", "Live floating reactions"], "Holy, Holy, Holy"],
      ["Interface language", "es", "Reacciones", ["Reacciones personales", "Expresiones cristianas", "Reacciones flotantes en vivo"], "Santo, Santo, Santo"],
      ["Idioma de la interfaz", "pt", "Reações", ["Reações pessoais", "Expressões cristãs", "Reações flutuantes ao vivo"], "Santo, Santo, Santo"],
    ]) {
      await page.locator("main select").selectOption(language, { force: true });
      for (const mode of ["dark", "light"]) {
        await page.emulateMedia({ colorScheme: mode });
        await page.waitForFunction(mode => document.documentElement.classList.contains(mode), mode);
        for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
          await page.setViewportSize({ width, height });
          await button(panelName).click();
          const panel = page.getByRole("group", { name: panelName, exact: true });
          assert.equal(await panel.getByRole("button").count(), 26);
          assert.doesNotMatch(await panel.innerText(), new RegExp(sectionNames.join("|")));
          assert.equal(await panel.getByRole("heading").count(), 0);
          assert.equal(await panel.getByRole("separator").count(), 0);
          const groups = sectionNames.map(name => panel.getByRole("group", { name, exact: true }).getByRole("button"));
          for (let j = 0; j < 3; j++) assert.equal(await groups[j].count(), [18, 6, 2][j]);
          assert.equal(await panel.getByRole("textbox").count(), 0);
          assert.equal(await panel.getByText("More emojis", { exact: true }).count(), 0);
          const size = await panel.evaluate(el => ({ height: el.getBoundingClientRect().height, scroll: el.scrollHeight > el.clientHeight,
            needed: innerHeight, min: Math.min(...[...el.querySelectorAll("button")].map(btn => Math.min(btn.getBoundingClientRect().width, btn.getBoundingClientRect().height))) }));
          assert.ok(size.height / size.needed >= .30 && size.height / size.needed <= .40, JSON.stringify({width,height,language,mode,size}));
          assert.ok(size.min >= 43.99, JSON.stringify({width,height,language,mode,size}));
          if (width <= 375) assert.equal(size.scroll, true);
          const longest = panel.getByRole("button", { name: phrase, exact: true });
          await longest.scrollIntoViewIfNeeded();
          const pill = longest.locator("span");
          await assertReadable(pill);
          assert.ok((await pill.boundingBox()).height < (await longest.boundingBox()).height);
          const rows = await pill.evaluate(el => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getClientRects().length;
          });
          assert.equal(rows, 1);
          assert.equal(await groups[0].first().evaluate(el => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
          await button(panelName).click();
        }
      }
    }
    await page.locator("main select").selectOption("en", { force: true });
    await page.setViewportSize({ width: 390, height: 844 });
    roomSocket("presence_state", { [fixture.guest]: { metas: [{ name: "Fixture guest", muted: true, phx_ref: "guest" }] } });
    await shown(page.getByText(/2 participants/));
    roomSocket("broadcast", { event: "reaction", payload: { from: "third", phrase: "holy" } });
    roomSocket("broadcast", { event: "reaction", payload: { from: fixture.guest, phrase: "glory" } });
    await shown(page.getByRole("status").filter({ hasText: "Glory to God" }));
    assert.equal(await page.getByRole("status").filter({ hasText: "Holy, Holy, Holy" }).count(), 0);

    await button("Minimize call").click();
    await page.getByLabel("Interface language").selectOption("es");
    await button("Volver a la llamada").click();
    await shown(page.getByRole("status").filter({ hasText: "Gloria a Dios" }));
    await button("Reacciones").click();
    const es = page.getByRole("group", { name: "Reacciones", exact: true });
    assert.equal(await es.getByRole("button").count(), 26);
    assert.equal(await es.getByText("Más emojis", { exact: true }).count(), 0);
    await es.getByRole("button", { name: "Amén", exact: true }).click();
    await shown(page.getByRole("status").filter({ hasText: /^Amén$/ }));
    assert.deepEqual(sentReactions, [{ from: fixture.owner, phrase: "amen" }]);
    await button("Reacciones").click();
    const live = es.getByRole("group", { name: "Reacciones flotantes en vivo", exact: true });
    const fire = live.getByRole("button", { name: "Enviar fuego flotante", exact: true });
    const heart = live.getByRole("button", { name: "Enviar corazón flotante", exact: true });
    await page.setViewportSize({ width: 375, height: 640 });
    assert.equal(await es.evaluate(el => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === "auto"), true);
    await fire.scrollIntoViewIfNeeded();
    const goldControls = await live.getByRole("button").evaluateAll(buttons => buttons.map(el => {
      const style = getComputedStyle(el);
      return { width: el.clientWidth, height: el.clientHeight, radius: parseFloat(style.borderTopLeftRadius), border: style.borderTopColor };
    }));
    assert.equal(goldControls.length, 2);
    for (const style of goldControls) {
      assert.equal(style.width, style.height);
      assert.ok(style.width > 44 && style.radius * 2 >= style.width);
      assert.equal(style.border, "rgb(183, 137, 62)");
    }
    await assertReadable(fire);
    await fire.dblclick();
    await heart.click();
    await shown(live);
    assert.deepEqual(sentReactions.slice(1), [
      { from: fixture.owner, float: "🔥" }, { from: fixture.owner, float: "🔥" }, { from: fixture.owner, float: "❤️" },
    ]);
    roomSocket("broadcast", { event: "reaction", payload: { from: fixture.guest, float: "❤️" } });
    await page.waitForFunction(() => document.querySelectorAll(".pf-prayer-float").length >= 4);
    await page.waitForFunction(() => [...document.querySelectorAll(".pf-prayer-float")].some(node =>
      new DOMMatrixReadOnly(getComputedStyle(node).transform).m42 < -10));
    await page.emulateMedia({ reducedMotion: "reduce" });
    roomSocket("broadcast", { event: "reaction", payload: { from: fixture.guest, float: "🔥" } });
    await page.waitForFunction(() => [...document.querySelectorAll(".pf-prayer-float")].some(node =>
      getComputedStyle(node).animationName === "pf-prayer-float-fade"));
    await page.waitForFunction(() => document.querySelectorAll(".pf-prayer-float").length === 0);
    await button("Reacciones").click();
    assert.equal(await page.evaluate(() => window.fixtureMicrophoneRequests), 0);
    await page.getByRole("status").filter({ hasText: /^Amén$/ }).waitFor({ state: "hidden", timeout: 5500 });
    await button("Minimizar llamada").click();
    await page.getByLabel("Idioma de la interfaz").selectOption("pt");
    await button("Voltar à chamada").click();
    roomSocket("broadcast", { event: "reaction", payload: { from: fixture.guest, phrase: "faithful" } });
    await shown(page.getByRole("status").filter({ hasText: "Deus é fiel" }));
    await button("Minimizar chamada").click();
    await page.getByLabel("Idioma da interface").selectOption("en");
    await shown(button("Return to call"));
    assert.equal(calls.joins, 1);
    assert.equal(calls.leaves, 0);
    assert.ok(initialMicStates.length > 0 && initialMicStates.every(Boolean));

    // Synthetic network loss; this does not exercise iPhone AVAudioSession.
    const authBeforeReconnect = calls.auth;
    await button("Return to call").click();
    await page.evaluate(() => { window.fixtureOnline = false; window.dispatchEvent(new Event("offline")); });
    await shown(page.getByText("Connection interrupted. Reconnecting…", { exact: true }));
    assert.equal(calls.joins, 1, "cannot reconnect before the browser is online");
    await page.evaluate(() => { window.fixtureOnline = true; window.dispatchEvent(new Event("online")); });
    await shown(page.getByText("Prayer in progress", { exact: true }));
    assert.equal(calls.joins, 2, "automatic recovery reconnects once");
    assert.equal(calls.leaves, 1, "the obsolete private channel was released");
    assert.equal(calls.auth, authBeforeReconnect, "recovery does not sign in again");
    assert.equal(initialMicStates.at(-1), true, "the recovered connection starts muted");
    assert.equal(await page.evaluate(() => window.fixtureMicrophoneRequests), 0);
    assert.equal(await page.getByText("Connection interrupted. Reconnecting…", { exact: true }).count(), 0);
    roomSocket("presence_state", { [fixture.guest]: { metas: [{ name: "Fixture guest", muted: true, phx_ref: "recovered-guest" }] } });
    await shown(page.getByText(/2 participants/));
    await button("Minimize call").click();
    await shown(button("Return to call"));
    assert.equal(calls.joins, 2, "minimizing the recovered room does not rejoin");
    await button("Leave call for me").click();
    await shown(button("Sign out"));
    denyRoom = true;
    await button("Open without notifying").click();
    await shown(page.getByText("Room access denied", { exact: true }));
    assert.equal(calls.joins, 3);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(500);
    assert.equal(calls.joins, 3, "a restored network must not retry an explicit access denial");
    denyRoom = false;
    await button("Retry connection").click();
    await shown(page.getByText("Prayer in progress", { exact: true }));
    assert.equal(calls.joins, 4, "explicit retry can re-enter after authorization is restored");
    await button("Leave call for me").click();
    invalidRoster = true;
    await page.reload();
    await shown(page.getByRole("alert"));
    assert.equal(await button("Open without notifying").count(), 0);
    assert.equal(calls.joins, 4);
    assert.deepEqual(calls.unexpected, []);
  } finally { await browser.close(); }
});
