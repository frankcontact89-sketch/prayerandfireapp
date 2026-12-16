// Run against a loopback Vite build using https://fixture.invalid with VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1", "Use the local disconnected fixture build");

test("Community hides foreign groups and legacy links, and only an admin sees the member-add action", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    for (const role of ["admin", "member", "owner"]) {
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
    const foreign = "20000000-0000-4000-8000-000000000022";
    const calls = [];
    let member=true, leaves=0;
    const body = page.locator("body");
    const button = name => page.getByRole("button", { name, exact: true });
    const shown = locator => locator.waitFor({ timeout: 7000 }).catch(async error => { throw new Error(await body.innerText(), { cause: error }); });
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const path = url.pathname.split("/").pop(), method = route.request().method();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers":"content-range", "access-control-allow-methods": "GET,HEAD,POST,PATCH,DELETE,OPTIONS" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      if(path==="community_group_members"&&method==="DELETE"){
        assert.equal(url.searchParams.get("group_id"),"eq."+gid);
        assert.equal(url.searchParams.get("user_id"),"eq."+uid);
        assert.match(route.request().headers().prefer,/count=exact/);
        member=false;leaves++;
        return route.fulfill({status:200,headers:{...headers,"content-range":"*/1"},json:null});
      }
      if (/invite_link|join_group_by_invite_token/.test(path)) calls.push(path);
      if(path==="community_groups") assert.equal(url.searchParams.get("id"),"in.("+gid+")");
      const rows = {
        user,
        profiles: [{ id: uid, username: "QA profile", email: user.email, avatar_url: null }, {id:peer,username:"José Conceição",avatar_url:null}],
        community_group_members: [...(member?[{ group_id: gid, user_id: uid, role }]:[]), ...(url.searchParams.has("group_id") ? [{group_id:gid,user_id:peer,role:"member"}] : [])],
        community_groups: [{ id: gid, name: "Fixture Invite Group", created_by: peer }, {id:foreign,name:"Foreign group must not appear"}],
        community_group_inbox_summaries: [{ group_id: gid, member_count: 2, unread_count: 0 }],
        community_can_create_group: false,
      };
      let data = rows[path] ?? [];
      if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
      if (method === "HEAD") return route.fulfill({ status: 200, headers });
      return route.fulfill({ status: 200, headers, json: data });
    });
    await page.goto(base+"/community?group="+foreign+"&call=1&invite="+"d".repeat(40));
    await shown(page.getByText("Fixture Invite Group",{exact:true}));
    assert.equal(await page.getByText("Foreign group must not appear",{exact:true}).count(),0);
    assert.equal(new URL(page.url()).searchParams.has("invite"),false);
    assert.equal(await page.getByRole("alertdialog").count(),0);
    assert.equal(await button("Explore community groups").count(),0);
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
    assert.equal(await button("Invite link").count(),0);
    assert.equal(await button("Revoke existing invite links").count(),0);
    assert.equal(await button("Add members").count(),role==="member"?0:1);
    assert.deepEqual(calls,[]);
    if(role==="owner"){
      const leave=button("Exit group");
      await leave.first().click();
      assert.equal(leaves,0,"opening confirmation does not delete membership");
      await button("Cancel").last().click();
      assert.equal(leaves,0,"cancel preserves membership");
      await leave.first().click();
      await leave.last().click();
      await page.getByText("No chats yet",{exact:true}).waitFor({timeout:7000});
      assert.equal(leaves,1);
      assert.equal(await page.getByText("Fixture Invite Group",{exact:true}).count(),0);
    }
    await page.close();
    }
  } finally { await browser.close(); }
});
