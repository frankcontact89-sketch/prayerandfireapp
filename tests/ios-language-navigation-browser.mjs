// Run with an isolated Vite build (VITE_SUPABASE_URL=https://fixture.invalid,
// VITE_PF_ISOLATED_STAGE=1), Chromium, and playwright-core.
// PLAYWRIGHT_MODULE may point to a locally installed playwright-core entry.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1", "Use a local isolated Vite build");

test("English → Spanish → Portuguese → English retains QA profile, groups, library and active room", async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    if (process.env.PF_DEBUG_TEST) { page.on("console", m => console.log(m.text())); page.on("pageerror", e => console.log(e.message)); page.on("websocket", ws => console.log("SOCKET", new URL(ws.url()).pathname)); }
    const uid = "10000000-0000-4000-8000-000000000001";
    const guest = "10000000-0000-4000-8000-000000000002";
    let groupObserver;
    let groupCall;
    let rejectActiveGroupConnection;
    let groupJoin = 0;
    let joinedMuted;
    const voiceActions = [];
    let heldMuteRequests = 0;
    let releaseHeldMute;
    const heldMute = new Promise(resolve => { releaseHeldMute = resolve; });
    const chat = [];
    let historyReads = 0;
    let releaseFirstHistory;
    const firstHistory = new Promise(resolve => { releaseFirstHistory = resolve; });
    let individuallyMuted = [];
    let requests = [guest];
    let massMuted = false;
    let groupAuthority = { admin: true, moderator: true };
    const gid = "20000000-0000-4000-8000-000000000001";
    const user = { id: uid, email: "qa@example.invalid", aud: "authenticated", role: "authenticated" };
    const session = { access_token: ["e30", Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join("."), refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, user };
    await page.addInitScript(s => {
      if (!localStorage.getItem("sb-fixture-auth-token")) localStorage.setItem("sb-fixture-auth-token", JSON.stringify(s));
      window.fixtureMicRequests = 0;
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: () => {
        window.fixtureMicRequests++;
        return Promise.reject(new Error("A remote action must not capture audio"));
      }});
    }, session);
    const activity = { joins: 0, leaves: 0, auth: 0, profiles: 0, denied: false };
    const ownJoins = new Set();
    const notices = [];
    let persistedName = "QA Stable Profile";
    let rejectProfileWrites = false;
    let profileWrites = 0;
    let phoneWrites = 0;
    let rejectProfileReads = false;
    let profileInserts = 0;
    await page.routeWebSocket("wss://fixture.invalid/**", socket => {
      socket.onMessage(message => {
        if (typeof message !== "string") return;
        const raw = JSON.parse(message);
        const array = Array.isArray(raw);
        const [joinRef, ref, topic, event, requestPayload] = array ? raw : [raw.join_ref, raw.ref, raw.topic, raw.event, raw.payload];
        if (process.env.PF_DEBUG_TEST) console.log("FRAME", { joinRef, ref, topic, event, key: requestPayload?.config?.presence?.key });
        if (topic === "realtime:voice-room:community-general" && event === "phx_join" && requestPayload?.config?.presence?.key === uid) {
          ownJoins.add(ref); activity.joins++;
        }
        if (topic === "realtime:voice-room:community-general" && event === "phx_leave" && ownJoins.has(joinRef)) activity.leaves++;
        if (topic === "realtime:voice-room:" + gid) {
          if (event === "phx_join") {
            assert.equal(requestPayload.config.private, true);
            const send = data => socket.send(JSON.stringify(array ? [ref, null, topic, "presence_state", data] :
              { join_ref: ref, ref: null, topic, event: "presence_state", payload: data }));
            if (requestPayload.config.presence.key === "observer:" + uid) groupObserver = send;
            if (requestPayload.config.presence.key === uid) {
              groupCall = send; groupJoin++;
              rejectActiveGroupConnection = () => socket.send(JSON.stringify(array
                ? [ref, null, topic, "phx_error", {message:"permission denied"}]
                : {join_ref:ref,ref:null,topic,event:"phx_error",payload:{message:"permission denied"}}));
            }
          }
          if (event === "presence" && requestPayload?.event === "track") joinedMuted = requestPayload.payload?.muted;
        }
        if (!ref) return;
        const payload = { status: "ok", response: { postgres_changes: (requestPayload?.config?.postgres_changes ?? []).map((filter, id) => ({ ...filter, id: id + 1 })) } };
        socket.send(JSON.stringify(array ? [joinRef, ref, topic, "phx_reply", payload] : { join_ref: joinRef, ref, topic, event: "phx_reply", payload }));
      });
    });
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const path = url.pathname.split("/").pop();
      const method = route.request().method();
      if (method === "POST" && path === "community-push") notices.push(route.request().postData());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "content-range", "content-range": "0-0/1" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (path === "profiles" && method === "POST") profileInserts++;
      if (path === "profiles" && method === "GET" && rejectProfileReads) {
        return route.fulfill({ status: 503, headers, json: { message: "fixture profile unavailable" } });
      }
      if (path === "profiles" && method === "PATCH") {
        assert.equal(url.searchParams.get("id"), `eq.${uid}`);
        profileWrites++;
        if (rejectProfileWrites) return route.fulfill({ status: 406, headers, json: { code: "PGRST116", message: "No rows updated" } });
        persistedName = route.request().postDataJSON().username;
      }
      if (path === "user_phone_numbers" && !["GET", "HEAD"].includes(method)) phoneWrites++;
      if (path === "prayer_room_voice_action") {
        const action = route.request().postDataJSON();
        assert.equal(action._room, gid);
        if (action._action === "mute" && heldMuteRequests === 0) {
          heldMuteRequests++;
          await heldMute;
          return route.fulfill({ status: 503, headers, json: { message: "fixture delayed reply" } }).catch(() => {});
        }
        voiceActions.push(action);
        if (action._action === "mute") individuallyMuted = [guest];
        if (action._action === "grant") { requests = []; individuallyMuted = []; }
        if (action._action === "mute_all") massMuted = true;
        return route.fulfill({ status: 200, headers, json: null });
      }
      if (path === "prayer_room_controls" && route.request().postDataJSON()?._room === gid) {
        return route.fulfill({ status: 200, headers, json: {
          ...groupAuthority, removed_users: [], voice_version: 1, mic_muted: false, voice_requested: false,
          voice_requests: requests, mic_muted_users: individuallyMuted,
          mute_all_active: massMuted, mute_all_exempt_users: [uid], turn_at: null,
        } });
      }
      const profile = { id: uid, username: persistedName, email: user.email, avatar_url: null };
      const group = { id: gid, name: "QA Stable Group", description: "QA only", updated_at: "2026-12-15T12:00:00Z", created_by: uid };
      const rows = {
        user, profiles: [profile, ...(url.searchParams.get("id")?.includes(guest) ? [{ id: guest, username: "Fixture speaker", avatar_url: "/prayer-fire-official-logo.webp" }] : [])],
        community_group_members: [{ group_id: gid, user_id: uid, role: "admin" }, ...(url.searchParams.has("group_id") ? [{group_id: gid, user_id: guest, role: "member"}] : [])],
        community_groups: [group],
        community_group_inbox_summaries: [{ group_id: gid, member_count: 2, unread_count: 0 }],
        community_can_create_group: false,
        prayer_room_controls: { admin: false, moderator: false, removed_users: [] },
        library_articles: [{ id: gid, is_published: true, category: "articles", title_en: "Fixture article", title_es: "Artículo de prueba", title_pt: "Artigo de teste" }],
      };
      if (path === "user") {
        activity.auth++;
        if (activity.denied) return route.fulfill({ status: 404, headers, json: { msg: "Staging transport unavailable" } });
      }
      if (path === "community_messages" && url.searchParams.get("group_id") === `eq.${gid}` && method === "GET") {
        const snapshot = [...chat];
        if (++historyReads === 1) await firstHistory;
        return route.fulfill({ status: 200, headers, json: snapshot });
      }
      if (path === "community_messages" && method === "POST") {
        const record = route.request().postDataJSON();
        assert.equal(record.group_id, gid);
        assert.equal(record.sender_id, uid);
        const message = { ...record, id: "30000000-0000-4000-8000-000000000001", created_at: new Date().toISOString() };
        chat.push(message);
        // Confirm REST but deliberately do not emit the Realtime notification.
        return route.fulfill({ status: 201, headers, json: { id: message.id } });
      }
      if (path === "profiles") activity.profiles++;
      if (path === "greek_words") return route.fulfill({ status: 503, headers });
      let data = rows[path] ?? [];
      if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
      return route.fulfill({ status: 200, headers, ...(method === "HEAD" ? {} : { json: data }) });
    });
    const button = (name, within = page) => within.getByRole("button", { name, exact: true });
    const shown = async locator => locator.waitFor({ state: "visible", timeout: 7000 }).catch(async error => { if (process.env.PF_DEBUG_TEST) console.log(activity, await page.locator("body").innerText()); throw error; });
    await page.goto(base);
    await button("Community").click();
    await shown(page.getByText("QA Stable Group", { exact: true }));
    await shown(page.getByText("QA Stable Profile", { exact: true }));
    for (let attempt = 0; !groupObserver && attempt < 50; attempt++) await new Promise(resolve => setTimeout(resolve, 40));
    assert.ok(groupObserver, "existing private group observer connects");
    const presence = () => ({ [guest]: { metas: [{ phx_ref: "fixture-guest", name: "Fixture speaker", muted: false, speakingAt: Date.now() - 500 }] } });
    groupObserver(presence());
    await shown(button("Join prayer in QA Stable Group"));
    await page.getByRole("button").filter({ has: page.getByText("QA Stable Group", { exact: true }) }).first().click();
    await shown(page.getByPlaceholder("Message Prayer & Fire"));
    for (let attempt = 0; historyReads === 0 && attempt < 50; attempt++) await page.waitForTimeout(40);
    assert.equal(historyReads, 1);
    try {
      for (let i = 0; i < 8; i++) {
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        await page.waitForTimeout(45);
      }
      assert.equal(historyReads, 1, "reconnect hints cannot start overlapping chat history requests");
    } finally {
      releaseFirstHistory();
    }
    for (let attempt = 0; historyReads === 1 && attempt < 50; attempt++) await page.waitForTimeout(40);
    assert.equal(historyReads, 2, "reconnect burst queues one follow-up");
    const composer = page.getByPlaceholder("Message Prayer & Fire");
    await composer.fill("Confirmed without WebSocket");
    await button("Send").click();
    await shown(page.getByText("Confirmed without WebSocket", { exact: true }));
    assert.equal(await composer.inputValue(), "");
    let preview = page.getByRole("region", { name: "Prayer live" });
    await shown(preview.getByText("1 connected", { exact: true }));
    await shown(preview.getByText("Fixture speaker", { exact: true }));
    await shown(preview.getByText("Speaking", { exact: true }));
    await shown(preview.locator("img"));
    groupObserver({ [guest]: { metas: [{ phx_ref: "fixture-guest", name: "Fixture speaker", muted: true }] } });
    await shown(preview.getByText("Listening", { exact: true }));
    groupObserver({});
    await preview.waitFor({ state: "hidden" });
    groupObserver(presence());
    await shown(preview.getByText("Speaking", { exact: true }));
    await button("Join prayer in QA Stable Group", preview).click();
    await shown(page.getByText("Prayer in progress", { exact: true }));
    assert.equal(groupJoin, 1);
    assert.ok(groupCall);
    assert.equal(joinedMuted, true);
    assert.equal(notices.length, 0);
    groupCall(presence());
    await shown(button("Fixture speaker"));
    const participant = button("Fixture speaker");
    const actions = page.getByRole("group", { name: "Participant actions" });
    const actionLabels = async () => (await actions.getByRole("button").allTextContents()).map(label => label.trim());
    await participant.click();
    await shown(button("Mute microphone", actions));
    assert.deepEqual(await actionLabels(), ["Mute microphone", "View profile"]);
    await button("View profile", actions).click();
    await shown(actions.getByText("Fixture speaker", { exact: true }));
    assert.equal(voiceActions.length, 0, "viewing a profile never issues a voice command");
    await button("Mute microphone", actions).click();
    try {
      await page.getByRole("alert").filter({hasText:"Action could not be applied"}).waitFor({timeout:6000});
      assert.equal(heldMuteRequests, 1);
      assert.equal(voiceActions.length, 0, "no automatic retry for an unconfirmed moderation action");
      assert.equal(await button("Mute microphone", actions).isEnabled(), true, "the moderator can retry");
      assert.equal(await button("Mute everyone").isEnabled(), true, "other moderation controls recover");
      assert.equal(await page.getByText("Action applied", {exact:true}).count(), 0);
    } finally {
      releaseHeldMute();
    }
    await button("Mute microphone", actions).click();
    await shown(page.getByText("Action applied", { exact: true }));
    assert.equal(await button("Mute microphone", actions).isEnabled(), false);
    await participant.click();
    await actions.waitFor({ state: "hidden" });
    await button("Participants").click();
    const roster = page.getByRole("list", { name: "Participants" });
    await button("Give the floor", roster).click();
    await button("Give the floor", roster).waitFor({ state: "hidden" });
    await button("Participants").click();
    groupAuthority = { admin: false, moderator: true };
    await button("Participants").click();
    await button("Make moderator", roster).waitFor({ state: "hidden", timeout: 7000 });
    await button("Participants").click();
    await participant.click();
    assert.deepEqual(await actionLabels(), ["Mute microphone", "View profile"]);
    groupAuthority = { admin: false, moderator: false };
    await button("Mute microphone", actions).waitFor({ state: "hidden", timeout: 7000 });
    assert.deepEqual(await actionLabels(), ["View profile"]);
    assert.equal(await button("Mute everyone").count(), 0);
    await button("View profile", actions).click();
    await shown(actions.getByText("Fixture speaker", { exact: true }));
    await page.keyboard.press("Escape");
    await actions.waitFor({ state: "hidden" });
    groupAuthority = { admin: true, moderator: true };
    await shown(button("Mute everyone"));
    await button("Mute everyone").click();
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some(e => e.textContent.trim() === "Mute everyone" && !e.disabled));
    assert.deepEqual(voiceActions.map(a => [a._action, a._target]), [["mute", guest], ["grant", guest], ["mute_all", null]]);
    assert.equal(await page.evaluate(() => window.fixtureMicRequests), 0);
    await button("Minimize call").click();
    await shown(button("Return to call"));
    assert.equal(groupJoin, 1, "minimizing in group chat does not rejoin");
    await button("Back").click();
    await button("Back").click();
    await page.evaluate(()=>{
      localStorage.setItem("pf_bible_view","verses");localStorage.setItem("pf_bible_chapter","1");
      localStorage.setItem("pf_bible_book","0");localStorage.setItem("pf_bible_lang","rvr");
    });
    await button("Holy Bible").click();
    const bible=page.getByRole("heading",{name:"Génesis 2",exact:true});
    await shown(bible);
    const noticesBeforeRetry=notices.length;
    rejectActiveGroupConnection();
    const retry=button("Retry connection");
    await shown(retry);
    assert.equal(groupJoin,1,"terminal failure must not reconnect without a tap");
    await retry.click();
    await retry.waitFor({state:"hidden",timeout:7000});
    await shown(bible);
    assert.equal(await page.evaluate(()=>localStorage.getItem("pf_bible_chapter")),"1");
    await page.waitForFunction(()=>!!document.querySelector('[aria-label="Unmute"]:not(:disabled)'));
    assert.equal(groupJoin,2,"one manual retry creates exactly one subscription");
    assert.equal(await page.evaluate(()=>window.fixtureMicRequests),0);
    assert.equal(notices.length,noticesBeforeRetry);
    await button("Leave call for me").click();
    await button("Home").click();
    await button("Community").click();
    await shown(page.getByText("QA Stable Group",{exact:true}));
    await page.getByRole("button", { name: /24h|Prayer Room/i }).first().click({ timeout: 4000 });
    await button("Start prayer call").click();
    await shown(page.getByText("Prayer in progress", { exact: true }));
    await button("Minimize call").click();
    await button("Back").click();
    // The side drawer must use the same in-app navigation as the bottom bar.
    // A full document reload would destroy the active prayer call and its player.
    await page.evaluate(() => { window.fixtureDrawerNavigationMarker = true; });
    await button("Menu").click();
    await page.locator("aside").getByRole("button",{name:"Community",exact:true}).click();
    await shown(page.getByText("QA Stable Group",{exact:true}));
    assert.equal(await page.evaluate(() => window.fixtureDrawerNavigationMarker),true,"Drawer must not reload the active room");
    await shown(button("Return to call"));
    assert.equal(activity.joins,1);
    assert.equal(activity.leaves,0);
    await button("Back").click();
    await button("Profile").click();
    for (const step of [
      ["Language", "Español", "Save Changes", "Perfil", "Comunidad", "Biblioteca", "Artículo de prueba", "Volver a la llamada"],
      ["Idioma", "Português", "Guardar Cambios", "Perfil", "Comunidade", "Biblioteca", "Artigo de teste", "Voltar à chamada"],
      ["Idioma", "English", "Salvar Alterações", "Profile", "Community", "Library", "Fixture article", "Return to call"],
    ]) {
      const [setting, choice, save, profileLabel, communityLabel, libraryLabel, article, callLabel] = step;
      await page.waitForFunction(() => [...document.querySelectorAll("input")].some(input => input.value === "QA Stable Profile"));
      const profileInput = page.getByRole("textbox").first();
      await profileInput.fill("QA unsaved draft");
      const profileRequests = activity.profiles;
      await page.getByRole("button", { name: new RegExp(`^${setting} (EN|ES|PT)$`, "i") }).click();
      const dialog = page.getByRole("dialog");
      await button(choice, dialog).click();
      await button(save, dialog).click();
      await shown(button(profileLabel));
      assert.equal(await profileInput.inputValue(), "QA unsaved draft", "language must not remount the open profile");
      assert.equal(activity.profiles, profileRequests, "language must not reload the open profile");
      assert.equal(activity.joins, 1, "language must not rejoin the active room");
      assert.equal(activity.leaves, 0, "language must not leave the active room");
      await button(libraryLabel).click();
      await shown(page.getByText(article, { exact: true }));
      await shown(page.getByRole("alert").filter({ hasText: /library|biblioteca/i }));
      await button(communityLabel).click();
      await shown(page.getByText("QA Stable Group", { exact: true }));
      await shown(page.getByText("QA Stable Profile", { exact: true }));
      await shown(button(callLabel));
      await page.getByRole("button", { name: /^(Back|Volver|Voltar|Atrás)$/ }).click();
      await button(profileLabel).click();
    }
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("sb-fixture-auth-token")).user.id);
    assert.equal(saved, uid);
    assert.equal(activity.joins, 1);
    assert.equal(activity.leaves, 0);
    // A proxy 404 must not send a real tester to the request-access screen.
    activity.denied = true;
    await button("Community").click();
    await shown(page.getByText("Could not check your connection to Community.", { exact: true }));
    activity.denied = false;
    await button("Try again").click();
    await shown(page.getByText("QA Stable Group", { exact: true }));
    assert.equal(activity.joins, 1);

    await page.getByRole("button", { name: /^(Back|Volver|Voltar|Atrás)$/ }).click();
    rejectProfileReads = true;
    await button("Profile").click();
    await shown(page.getByText("Could not load your profile.", { exact: false }));
    assert.equal(profileInserts, 0, "temporary profile read error must not create a profile");
    assert.equal(await button("Save Changes").isEnabled(), false);
    rejectProfileReads = false;
    await button("Try again").click();
    await button("Save Changes").waitFor({ state: "visible" });
    await page.getByRole("textbox").first().fill("QA saved profile");
    await button("Save Changes").click();
    await shown(page.getByText(/Profile updated/i).last());
    assert.equal(persistedName, "QA saved profile");
    assert.equal(profileWrites, 1);
    assert.equal(phoneWrites, 0, "saving a name must not delete an unchanged phone record");
    await page.reload();
    await button("Profile").click();
    await page.waitForFunction(() => [...document.querySelectorAll("input")].some(input => input.value === "QA saved profile"));
    rejectProfileWrites = true;
    await page.getByRole("textbox").first().fill("Failed update");
    await button("Save Changes").click();
    await shown(page.getByText("No rows updated", { exact: true }).last());
    assert.equal(persistedName, "QA saved profile");
    assert.equal(phoneWrites, 0);
    const signIn = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    let signInAttempts = 0;
    await signIn.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (url.pathname.endsWith("/signup")) throw new Error("Isolated app must not call public signup");
      if (url.pathname.endsWith("/token") && ++signInAttempts === 1) {
        return route.fulfill({ status: 404, headers, json: { message: "Fixture unavailable" } });
      }
      const json = url.pathname.endsWith("/token") ? session : url.pathname.endsWith("/user") ? user : [];
      return route.fulfill({ status: 200, headers, json });
    });
    await signIn.goto(base);
    const signInButton = signIn.getByRole("button", { name: "Sign In", exact: true });
    await signInButton.waitFor({ state: "visible" });
    assert.equal(await signIn.getByRole("button", { name: /create account|sign up/i }).count(), 0);
    await signIn.locator('input[type="email"]').fill(user.email);
    await signIn.locator('input[type="password"]').fill("fixture-password");
    await signInButton.click();
    await signIn.getByRole("alert").getByText(/Cannot reach the sign-in server/).waitFor({ state: "visible" });
    await signInButton.click();
    await signIn.getByRole("button", { name: "Community", exact: true }).waitFor({ state: "visible" });
    assert.equal(signInAttempts, 2);
  } finally {
    await browser.close();
  }
});
