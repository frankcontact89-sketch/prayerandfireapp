// Use a loopback build with VITE_SUPABASE_URL=https://fixture.invalid and VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");

test("group navigation keeps draft text in its own group and clears only the confirmed originating draft", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  let release;
  const delayedSend = new Promise(resolve => { release = resolve; });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const uid = "10000000-0000-4000-8000-000000000001";
    const user = { id: uid, email: "qa@example.invalid", aud: "authenticated", role: "authenticated" };
    const token = ["e30", Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join(".");
    const session = { access_token: token, refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, user };
    await page.addInitScript(value => localStorage.setItem("sb-fixture-auth-token", JSON.stringify(value)), session);
    await page.routeWebSocket("wss://fixture.invalid/**", socket => {
      socket.onMessage(message => {
        if (typeof message !== "string") return;
        const raw = JSON.parse(message), array = Array.isArray(raw);
        const [joinRef, ref, topic, , requestPayload] = array ? raw : [raw.join_ref, raw.ref, raw.topic, raw.event, raw.payload];
        if (!ref) return;
        const payload = { status: "ok", response: { postgres_changes: (requestPayload?.config?.postgres_changes ?? []).map((filter, id) => ({ ...filter, id: id + 1 })) } };
        socket.send(JSON.stringify(array ? [joinRef, ref, topic, "phx_reply", payload] : { join_ref: joinRef, ref, topic, event: "phx_reply", payload }));
      });
    });
    const groups = ["Fixture Group A","Fixture Group B"].map((name,index) => ({
      id: `20000000-0000-4000-8000-00000000000${index + 1}`, name, created_by: uid, updated_at: "2026-12-15T12:00:00Z",
    }));
    const original = { id: "30000000-0000-4000-8000-000000000001", group_id: groups[0].id,
      sender_id: uid, body: "Message requiring a reply in A only", created_at: "2026-12-15T12:00:00Z" };
    const messages = [original], writes = [];
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const path = url.pathname.split("/").pop(), method = route.request().method();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,PATCH,OPTIONS" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (path === "community_messages" && method === "POST") {
        const record = route.request().postDataJSON();
        writes.push(record);
        if (writes.length === 1) await delayedSend;
        const { id } = record; // PostgreSQL returns the submitted id for an idempotent send.
        messages.push({ ...record, id, created_at: new Date().toISOString() });
        return route.fulfill({ status: 201, headers, json: { id } });
      }
      const groupFilter = url.searchParams.get("group_id");
      if (path === "community_messages" && method === "GET" && groupFilter) {
        return route.fulfill({ status: 200, headers, json: messages.filter(row => "eq." + row.group_id === groupFilter) });
      }
      const rows = {
        user, profiles: [{ id: uid, username: "QA profile", avatar_url: null }],
        community_group_members: groups.map(group => ({ group_id: group.id, user_id: uid, role: "member" })).filter(row => !groupFilter || "eq." + row.group_id === groupFilter),
        community_groups: groups,
        community_group_inbox_summaries: groups.map(group => ({ group_id: group.id, member_count: 1, unread_count: 0 })),
        community_can_create_group: false,
      };
      let data = rows[path] ?? [];
      if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
      return route.fulfill({ status: 200, headers, ...(method === "HEAD" ? {} : { json: data }) });
    });
    const button = name => page.getByRole("button", { name, exact: true });
    const composer = page.getByPlaceholder("Message Prayer & Fire", { exact: true });
    const openGroup = async index => {
      await page.getByRole("button").filter({ has: page.getByText(groups[index].name, {exact:true}) }).first().click({timeout:6000});
      await composer.waitFor({state:"visible",timeout:6000});
    };
    const back = () => button("Back").click({timeout:6000});
    await page.goto(base);
    await button("Community").click({timeout:6000});
    await openGroup(0);
    await page.getByText(original.body, {exact:true}).waitFor({timeout:6000});
    await page.locator("main").getByRole("button",{name:"Message options",exact:true}).click();
    await button("Star message").waitFor({state:"visible",timeout:6000});
    await button("Reply").click();
    await page.getByText("Replying to You", { exact: true }).waitFor({ timeout:6000 });
    await composer.fill("Draft intended for A only");
    await back();
    await openGroup(1);
    assert.equal(await composer.inputValue(), "", "Group A's draft must not appear in Group B");
    assert.equal(await page.getByText("Replying to You",{exact:true}).count(),0,"Group A's reply target must not appear in B");
    await composer.fill("Independent draft for B");
    await back();
    await openGroup(0);
    assert.equal(await composer.inputValue(), "Draft intended for A only");
    await button("Send").click();
    for (let i=0; !writes.length && i<50; i++) await page.waitForTimeout(40);
    assert.equal(writes.length, 1, "the first message must be pending before navigating");
    assert.equal(writes[0].group_id, groups[0].id);
    await back();
    await openGroup(1);
    assert.equal(await composer.inputValue(), "Independent draft for B");
    release();
    for (let i=0; !(await button("Send").isEnabled()) && i<50; i++) await page.waitForTimeout(40);
    assert.equal(await composer.inputValue(), "Independent draft for B");
    await button("Send").click();
    await page.getByText("Independent draft for B",{exact:true}).waitFor({state:"visible",timeout:6000});
    assert.deepEqual(writes.map(row => [row.group_id,row.body,row.reply_to]), [
      [groups[0].id,"Draft intended for A only",null],
      [groups[1].id,"Independent draft for B",null],
    ]);
    await back();
    await openGroup(0);
    assert.equal(await composer.inputValue(), "", "the confirmed draft should not wait to be sent twice");
    await page.getByText("Draft intended for A only",{exact:true}).waitFor({state:"visible",timeout:6000});
    assert.equal(writes.length,2);
  } finally {
    release();
    await browser.close();
  }
});
