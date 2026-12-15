// Run with a loopback Vite build using VITE_SUPABASE_URL=https://fixture.invalid
// and VITE_PF_ISOLATED_STAGE=1. The file, account, group and media are synthetic.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1", "Use the disconnected fixture build");

function testWave() {
  const rate = 8000, samples = rate * 20, file = Buffer.alloc(44 + samples * 2);
  file.write("RIFF", 0); file.writeUInt32LE(file.length - 8, 4); file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write("data", 36);
  file.writeUInt32LE(samples * 2, 40);
  return file;
}

test("group uploads and plays audio independently of a stalled attachment signer and preserves playback on reconnect", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  let unblockDocument;
  const slowDocument = new Promise(resolve => { unblockDocument = resolve; });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const uid = "10000000-0000-4000-8000-000000000001";
    const gid = "20000000-0000-4000-8000-000000000001";
    const user = { id: uid, email: "qa@example.invalid", aud: "authenticated", role: "authenticated" };
    const token = ["e30", Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join(".");
    const session = { access_token: token, refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, user };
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
    const group = { id: gid, name: "Fixture Media Group", description: "Synthetic only", updated_at: "2026-12-15T12:00:00Z", created_by: uid };
    const makeId = n => `30000000-0000-4000-8000-00000000000${n}`;
    const messages = [{ id: makeId(1), sender_id: uid, media_url: `${uid}/${gid}/delayed.txt`, media_type: "document", created_at: "2026-12-15T12:00:00Z" }];
    const wave = testWave();
    let docSigns = 0, audioSigns = 0, reads = 0, storageWrites = 0, messageWrites = 0;
    let uploadedPath;
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const path = url.pathname.split("/").pop(), method = route.request().method();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,PATCH,OPTIONS" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (method === "POST" && url.pathname.includes("/storage/v1/object/sign/community-media/")) {
        if (path === "delayed.txt") { docSigns++; await slowDocument; }
        else { audioSigns++; }
        return route.fulfill({ status: 200, headers, json: { signedURL: `/object/sign/community-media/${path}?token=fixture` } });
      }
      if (method === "GET" && url.pathname.includes("/storage/v1/object/sign/community-media/") && path.endsWith(".wav")) {
        const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
        const from = Number(range?.[1] || 0), to = range?.[2] ? Math.min(Number(range[2]), wave.length - 1) : wave.length - 1;
        return route.fulfill({
          status: range ? 206 : 200, contentType: "audio/wav", body: wave.subarray(from, to + 1),
          headers: { ...headers, "accept-ranges": "bytes", ...(range ? { "content-range": `bytes ${from}-${to}/${wave.length}` } : {}) },
        });
      }
      if (method === "POST" && url.pathname.includes("/storage/v1/object/community-media/")) {
        uploadedPath = url.pathname.split("/community-media/")[1];
        storageWrites++;
        return route.fulfill({ status: 200, headers, json: { Key: uploadedPath } });
      }
      if (path === "community_messages" && method === "POST") {
        const row = route.request().postDataJSON();
        assert.equal(row.group_id, gid);
        assert.equal(row.sender_id, uid);
        assert.equal(row.media_type, "audio");
        assert.equal(row.media_url, uploadedPath);
        messageWrites++;
        messages.push({ ...row, id: makeId(2), created_at: "2026-12-15T12:01:00Z" });
        return route.fulfill({ status: 201, headers, json: { id: makeId(2) } });
      }
      if (path === "community_messages" && method === "GET" && url.searchParams.get("group_id") === `eq.${gid}`) {
        reads++;
        return route.fulfill({ status: 200, headers, json: messages });
      }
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
    await page.goto(base);
    await page.getByRole("button", { name: "Community", exact: true }).click({ timeout: 8000 });
    await page.getByRole("button").filter({ hasText: group.name }).click({ timeout: 8000 });
    const audioInput = page.locator('input[type="file"][accept*="audio/"]');
    await audioInput.setInputFiles({ name: "fixture-note.wav", mimeType: "audio/wav", buffer: wave });
    const play = page.getByRole("button", { name: "Play audio", exact: true });
    await play.waitFor({ state: "visible", timeout: 6000 });
    assert.equal(docSigns, 1, "The document signer is waiting and should not block the audio");
    assert.equal(audioSigns, 1);
    assert.equal(storageWrites, 1);
    assert.equal(messageWrites, 1);
    const audio = page.locator("audio");
    await audio.evaluate(element => { window.originalAudioElement = element; });
    await play.click();
    await page.getByRole("button", { name: "Pause audio", exact: true }).waitFor({ state: "visible", timeout: 6000 });
    messages.push({ id: makeId(3), sender_id: uid, body: "New message while listening", created_at: "2026-12-15T12:02:00Z" });
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.getByText("New message while listening", { exact: true }).waitFor({ state: "visible", timeout: 6000 });
    assert.ok(reads >= 2);
    assert.equal(await audio.evaluate(element => element === window.originalAudioElement && !element.paused), true);
    assert.equal(audioSigns, 1, "A still-fresh URL should not re-sign on a history refresh");
    unblockDocument();
    await page.getByRole("link", { name: "Document", exact: true }).waitFor({ state: "visible", timeout: 6000 });
    messages.push(
      { id: makeId(4), sender_id: uid, body: "Oración y bênção", created_at: "2026-12-15T12:03:00Z" },
      { id: makeId(5), sender_id: uid, body: "Oración borrada", created_at: "2026-12-15T12:04:00Z", deleted_at: "2026-12-15T12:05:00Z" },
    );
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.getByText("Oración y bênção", { exact: true }).waitFor({ state: "visible", timeout: 6000 });
    await page.getByRole("button",{name:"Group info",exact:true}).click();
    await page.getByRole("button",{name:"Search messages",exact:true}).click();
    const search = page.getByPlaceholder("Search messages", { exact: true });
    await search.fill(" oracion ");
    await page.getByText("Oración y bênção", { exact: true }).waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await page.getByText("Message deleted",{exact:true}).count(),0,"search must not match the hidden body of a deleted message");
    await search.fill("BENCAO");
    await page.getByText("Oración y bênção", { exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await search.fill("unmatched query");
    await page.getByRole("status").filter({hasText:"No matching messages in this chat."}).waitFor({state:"visible",timeout:5000});
    await page.getByRole("button",{name:"Back",exact:true}).click();
    await page.getByRole("button").filter({hasText:group.name}).click();
    assert.equal(await search.count(),0,"reopening the chat must not inherit the old search");
    await page.getByText("Oración y bênção", { exact: true }).waitFor({ state: "visible", timeout: 5000 });
  } finally {
    unblockDocument();
    await browser.close();
  }
});
