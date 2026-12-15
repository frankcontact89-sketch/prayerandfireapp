// Loopback Vite build only: https://fixture.invalid and VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");

test("voice recorder retains the original capture after a storage failure but won't resend an unconfirmed insert", async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const uid = "10000000-0000-4000-8000-000000000001";
    const gid = "20000000-0000-4000-8000-000000000001";
    const user = { id: uid, email: "qa@example.invalid", aud: "authenticated", role: "authenticated" };
    const token = ["e30", Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join(".");
    const session = { access_token: token, refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, user };
    await page.addInitScript(session => {
      localStorage.setItem("sb-fixture-auth-token", JSON.stringify(session));
      window.captureTracks = [];
      const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async constraints => {
        const stream = await getUserMedia(constraints);
        window.captureTracks.push(...stream.getAudioTracks());
        return stream;
      };
    }, session);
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
    const group = { id: gid, name: "Fixture Recordings", updated_at: "2026-12-15T12:00:00Z", created_by: uid };
    const messages = [], bodies = [];
    let inserted = 0, deleted = 0, unknownCommitted = false;
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const path = url.pathname.split("/").pop(), method = route.request().method();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,PATCH,DELETE,OPTIONS" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (url.pathname.includes("/storage/v1/object/") && method === "DELETE") deleted++;
      if (method === "POST" && url.pathname.includes("/storage/v1/object/sign/community-media/")) {
        return route.fulfill({ status: 200, headers, json: { signedURL: `/object/sign/community-media/${path}?token=fixture` } });
      }
      if (method === "POST" && url.pathname.includes("/storage/v1/object/community-media/")) {
        const multipart = await new Response(route.request().postDataBuffer(), { headers: route.request().headers() }).formData();
        const file = [...multipart.values()].find(value => value instanceof Blob);
        bodies.push({ name: file?.name, bytes: file ? Buffer.from(await file.arrayBuffer()) : null });
        if (bodies.length === 1) return route.fulfill({ status: 503, headers, json: { statusCode: "503", message: "Storage temporarily unavailable" } });
        return route.fulfill({ status: 200, headers, json: { Key: path } });
      }
      if (path === "community_messages" && method === "POST") {
        const row = route.request().postDataJSON(), id = `30000000-0000-4000-8000-00000000000${++inserted}`;
        assert.equal(row.group_id, gid);
        assert.equal(row.media_type, "audio");
        messages.push({ ...row, id, created_at: new Date().toISOString() });
        if (inserted === 2) {
          unknownCommitted = true;
          return route.fulfill({ status: 504, headers, json: { message: "Timed out after commit" } });
        }
        return route.fulfill({ status: 201, headers, json: { id } });
      }
      if (path === "community_messages" && method === "GET") return route.fulfill({ status: 200, headers, json: messages });
      const rows = {
        user, profiles: [{ id: uid, username: "QA member", avatar_url: null }],
        community_group_members: [{ group_id: gid, user_id: uid, role: "member" }],
        community_groups: [group],
        community_group_inbox_summaries: [{ group_id: gid, member_count: 1, unread_count: 0 }],
        community_can_create_group: false,
      };
      let data = rows[path] ?? [];
      if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
      return route.fulfill({ status: 200, headers, ...(method === "HEAD" ? {} : { json: data }) });
    });
    const button = name => page.getByRole("button", { name, exact: true });
    const startAndSend = async () => {
      await button("Voice message").click({ timeout: 8000 });
      await page.getByText("0:01", { exact: true }).waitFor({ state: "visible", timeout: 8000 });
      await button("Send").click();
    };
    await page.goto(base);
    await button("Community").click();
    await page.getByRole("button").filter({ hasText: group.name }).click({ timeout: 8000 });
    await startAndSend();
    await page.getByText("Voice note not uploaded. Try again without re-recording.", { exact: true }).waitFor({ state: "visible", timeout: 6000 });
    assert.equal(inserted, 0, "storage failure must not create a message");
    assert.deepEqual(await page.evaluate(() => window.captureTracks.map(track => track.readyState)), ["ended"]);
    await button("Try again").click();
    await button("Voice message").waitFor({ state: "visible", timeout: 6000 });
    assert.equal(inserted, 1);
    assert.equal(bodies.length, 2);
    assert.ok(bodies[0].bytes?.length > 0, "test must upload actual recorded bytes");
    assert.deepEqual(bodies[0], bodies[1], "retry uploads the same nonempty recording without starting a new capture");
    assert.equal(await page.evaluate(() => window.captureTracks.length), 1);
    await startAndSend();
    await page.getByText("Delivery not confirmed. Check the chat before sending again.", { exact: true }).first().waitFor({ state: "visible", timeout: 6000 });
    assert.ok(unknownCommitted);
    assert.equal(await button("Try again").count(), 0);
    assert.equal(await button("Send").isEnabled(), false);
    await page.waitForFunction(() => document.querySelectorAll("audio").length === 2);
    assert.equal(inserted, 2, "refresh recovered the committed note without a duplicate insert");
    assert.equal(deleted, 0, "unknown commit must not delete the media that a message may reference");
    assert.deepEqual(await page.evaluate(() => window.captureTracks.map(track => track.readyState)), ["ended", "ended"]);
  } finally {
    await browser.close();
  }
});
