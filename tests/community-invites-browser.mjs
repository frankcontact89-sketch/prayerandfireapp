// Run against a loopback Vite build using https://fixture.invalid with VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1", "Use the local disconnected fixture build");

test("an admin can revoke old links without reissuing one; a regular member cannot manage invites", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    for (const role of ["admin", "member"]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const uid = "10000000-0000-4000-8000-000000000001";
    const peer = "10000000-0000-4000-8000-000000000002";
    const user = { id: uid, email: "qa@example.invalid", aud: "authenticated", role: "authenticated" };
    const session = {
      access_token: ["e30", Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join("."),
      refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, user,
    };
    await page.addInitScript(value => localStorage.setItem("sb-fixture-auth-token", JSON.stringify(value)), session);
    await page.routeWebSocket("wss://fixture.invalid/**", socket => {
      socket.onMessage(message => {
        if (typeof message !== "string") return;
        const raw = JSON.parse(message);
        const array = Array.isArray(raw);
        const [joinRef, ref, topic, , requestPayload] = array ? raw : [raw.join_ref, raw.ref, raw.topic, raw.event, raw.payload];
        if (!ref) return;
        const payload = { status: "ok", response: { postgres_changes: (requestPayload?.config?.postgres_changes ?? []).map((filter, id) => ({ ...filter, id: id + 1 })) } };
        socket.send(JSON.stringify(array ? [joinRef, ref, topic, "phx_reply", payload] : { join_ref: joinRef, ref, topic, event: "phx_reply", payload }));
      });
    });
    const gid = "20000000-0000-4000-8000-000000000021";
    const calls = [];
    const body = page.locator("body");
    const button = name => page.getByRole("button", { name, exact: true });
    const shown = locator => locator.waitFor({ timeout: 7000 }).catch(async error => { throw new Error(await body.innerText(), { cause: error }); });
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const path = url.pathname.split("/").pop(), method = route.request().method();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,PATCH,OPTIONS" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (/^(?:create|revoke)_group_invite_link/.test(path)) {
        calls.push(path);
        assert.equal(role, "admin");
        assert.deepEqual(route.request().postDataJSON(), { _group_id: gid });
        return route.fulfill({ status: 200, headers, json: path === "create_group_invite_link" ? "d".repeat(40) : null });
      }
      const rows = {
        user,
        profiles: [{ id: uid, username: "QA profile", email: user.email, avatar_url: null }, {id:peer,username:"José Conceição",avatar_url:null}],
        community_group_members: [{ group_id: gid, user_id: uid, role }, ...(url.searchParams.has("group_id") ? [{group_id:gid,user_id:peer,role:"member"}] : [])],
        community_groups: [{ id: gid, name: "Fixture Invite Group", created_by: peer }],
        community_group_inbox_summaries: [{ group_id: gid, member_count: 2, unread_count: 0 }],
        community_can_create_group: false,
      };
      let data = rows[path] ?? [];
      if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
      if (method === "HEAD") return route.fulfill({ status: 200, headers });
      return route.fulfill({ status: 200, headers, json: data });
    });
    await page.goto(base);
    await button("Community").click({ timeout: 7000 });
    await page.getByRole("button").filter({ has: page.getByText("Fixture Invite Group", { exact: true }) }).first().click({ timeout: 7000 });
    await page.getByRole("button").filter({ has: page.getByText("Fixture Invite Group", { exact: true }) }).first().click({ timeout: 7000 });
    await shown(button("View group members"));
    await button("View group members").click();
    const memberSearch=page.getByPlaceholder("Search people", {exact:true});
    await shown(memberSearch);
    await shown(page.getByText("José Conceição",{exact:true}));
    await memberSearch.fill("jose conceicao");
    await shown(page.getByText("José Conceição",{exact:true}));
    await button("Back").last().click();
    const revoke = button("Revoke existing invite links");
    if (role === "admin") {
      await revoke.click({ timeout: 7000 });
      const confirm = page.getByRole("alertdialog");
      await shown(confirm.getByText("Existing links and their QR codes will stop working."));
      await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.deepEqual(calls, [], "there is no write before explicit confirmation");
      await revoke.click({ timeout: 7000 });
      await confirm.getByRole("button", { name: "Revoke", exact: true }).click();
      await confirm.waitFor({ state: "hidden", timeout: 7000 });
      assert.deepEqual(calls, ["revoke_group_invite_links"], "an old link can be revoked without minting a replacement");
      await button("Invite link").click({ timeout: 7000 });
      await shown(page.getByText("https://fixture.invalid/community?invite=" + "d".repeat(40), { exact: true }));
      assert.deepEqual(calls, ["revoke_group_invite_links", "create_group_invite_link"]);
    } else {
      assert.equal(await revoke.count(), 0);
      assert.equal(await button("Invite link").count(), 0);
      assert.deepEqual(calls, []);
    }
    await page.close();
    }
  } finally { await browser.close(); }
});
