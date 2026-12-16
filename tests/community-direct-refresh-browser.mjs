// Run against a loopback Vite build using https://fixture.invalid with VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1", "Use the local disconnected fixture build");

const deferred = () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  return { pending, release };
};

test("Community private chat serializes reconnect refreshes and retains confirmed sends across old responses", async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const first = deferred(), second = deferred();
  const firstStarted = deferred(), secondStarted = deferred();
  const inbox = deferred(), inboxStarted = deferred();
  const secondDone = deferred(), receiptReply = deferred();
  try {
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
    const incoming = {
      id: "30000000-0000-4000-8000-000000000001", sender_id: peer, recipient_id: uid,
      body: "Earlier private message", created_at: "2026-12-15T12:00:00Z", read_at: null,
    };
    const messages = [incoming];
    let reads = 0, readsActive = 0, peak = 0, writes = 0, receipts = 0;
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const path = url.pathname.split("/").pop(), method = route.request().method();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,PATCH,OPTIONS" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (path === "community_direct_messages") {
        if (method === "GET") {
          assert.match(url.searchParams.get("or"), new RegExp(`sender_id.eq.${uid},recipient_id.eq.${peer}`));
          const snapshot = [...messages].reverse();
          const n = ++reads;
          peak = Math.max(peak, ++readsActive);
          if (n === 1) { firstStarted.release(); await first.pending; }
          if (n === 2) { secondStarted.release(); await second.pending; }
          --readsActive;
          await route.fulfill({ status: 200, headers, json: snapshot });
          if (n === 2) secondDone.release();
          return;
        }
        if (method === "POST") {
          const { recipient_id, body } = route.request().postDataJSON();
          assert.equal(recipient_id, peer);
          assert.equal(body, "Confirmed privately");
          writes++;
          const row = { id: "30000000-0000-4000-8000-000000000002", sender_id: uid, recipient_id, body, created_at: "2026-12-15T12:01:00Z", read_at: null };
          messages.push(row);
          // Intentionally do not issue a Realtime event after the insert.
          return route.fulfill({ status: 201, headers, json: row });
        }
        if (method === "PATCH") {
          assert.equal(url.searchParams.get("recipient_id"), `eq.${uid}`);
          assert.equal(url.searchParams.get("read_at"), "is.null");
          assert.equal(url.searchParams.get("id"), `in.(${incoming.id})`);
          receipts++;
          await receiptReply.pending;
          incoming.read_at = route.request().postDataJSON().read_at;
          return route.fulfill({ status: 204, headers });
        }
      }
      if(path==="community_direct_threads"){ inboxStarted.release(); await inbox.pending; }
      const rows = {
        user,
        profiles: [{ id: uid, username: "QA profile", email: user.email, avatar_url: null }],
        community_direct_threads: [{ id: peer, username: "Fixture private contact", avatar_url: null, body: incoming.body, created_at: incoming.created_at, unread: 1 }],
        community_can_create_group: false,
      };
      let data = rows[path] ?? [];
      if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
      return route.fulfill({ status: 200, headers, ...(method === "HEAD" ? {} : { json: data }) });
    });
    await page.goto(base);
    await page.getByRole("button", { name: "Community", exact: true }).click({ timeout: 8000 });
    await inboxStarted.pending;
    await page.waitForTimeout(180);
    assert.equal(await page.getByText("No chats yet",{exact:true}).count(),0,"partial list must never announce that there are no chats");
    inbox.release();
    const options = page.getByRole("button", { name: "Chat options", exact: true });
    await options.click({ timeout: 8000 });
    assert.equal(await page.getByRole("button", { name: /favorite/i }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Archive", exact: true }).count(), 1);
    await options.click();
    await page.getByRole("button").filter({ hasText: "Fixture private contact" }).click({ timeout: 8000 });
    const withinDeadline = async (operation, label) => {
      let timer;
      try {
        return await Promise.race([operation, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), 8000); })]);
      } finally { clearTimeout(timer); }
    };
    await withinDeadline(firstStarted.pending, "Opening a conversation must request history");
    for (let i = 0; i < 8; i++) {
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.waitForTimeout(45);
    }
    assert.equal(reads, 1, "No overlapping history GET during reconnect bursts");
    const composer = page.getByRole("textbox", { name: "Message", exact: true });
    const sent = page.getByText("Confirmed privately", { exact: true });
    await composer.fill("Confirmed privately");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await sent.waitFor({ state: "visible", timeout: 8000 });
    assert.equal(writes, 1);
    assert.equal(await composer.inputValue(), "");
    first.release();
    await withinDeadline(secondStarted.pending, "The missed Realtime send and reconnect hints require one catch-up");
    assert.equal(peak, 1);
    // Hold the fresh response so only a remnant of the stale GET could hide this row.
    assert.ok(await sent.isVisible(), "An old GET must not hide a server-confirmed send");
    second.release();
    await withinDeadline(secondDone.pending, "The fresh history GET should complete");
    await page.getByRole("listitem").filter({ hasText: "Earlier private message" }).waitFor({ state: "visible", timeout: 8000 });
    assert.equal(await sent.count(), 1);
    for (let i = 0; !receipts && i < 40; i++) await page.waitForTimeout(25);
    assert.equal(receipts, 1);
    assert.equal(reads, 2, "Only one catch-up query is needed");
    messages.push({...incoming,id:"30000000-0000-4000-8000-000000000003",body:"Arrived while receipt waited",created_at:"2026-12-15T12:02:00Z",read_at:"2026-12-15T12:02:02Z"});
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.getByText("Arrived while receipt waited", {exact:true}).waitFor({timeout:4000});
    assert.equal(receipts,1,"pending read receipt is not duplicated");
    assert.equal(peak,1,"the read receipt does not cause parallel history reads");
    receiptReply.release();
  } finally {
    inbox.release();
    first.release();
    second.release();
    receiptReply.release();
    await browser.close();
  }
});
