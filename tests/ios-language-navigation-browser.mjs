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
    const gid = "20000000-0000-4000-8000-000000000001";
    const user = { id: uid, email: "qa@example.invalid", aud: "authenticated", role: "authenticated" };
    const session = { access_token: ["e30", Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join("."), refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, user };
    await page.addInitScript(s => {
      if (!localStorage.getItem("sb-fixture-auth-token")) localStorage.setItem("sb-fixture-auth-token", JSON.stringify(s));
    }, session);
    const activity = { joins: 0, leaves: 0, auth: 0, profiles: 0, denied: false };
    const ownJoins = new Set();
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
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,OPTIONS", "access-control-expose-headers": "content-range", "content-range": "0-0/1" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      const profile = { id: uid, username: "QA Stable Profile", email: user.email, avatar_url: null };
      const group = { id: gid, name: "QA Stable Group", description: "QA only", updated_at: "2026-12-15T12:00:00Z", created_by: uid };
      const rows = {
        user, profiles: [profile],
        community_group_members: [{ group_id: gid, user_id: uid, role: "admin" }],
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
    await page.getByRole("button", { name: /24h|Prayer Room/i }).first().click({ timeout: 4000 });
    await button("Start prayer call").click();
    await shown(page.getByText("Prayer in progress", { exact: true }));
    await button("Minimize call").click();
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
  } finally {
    await browser.close();
  }
});
