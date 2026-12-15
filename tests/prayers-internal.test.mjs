import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createPrayersPolicy, PRAYERS_ORIGIN } from "../src/lib/prayers-internal.ts";
import { assertPrayersBuild, assertPrayersOrigin } from "../scripts/testflight-prayers-preflight.mjs";

const owner = "10000000-0000-4000-8000-000000000001";
const guest = "10000000-0000-4000-8000-000000000002";
const third = "10000000-0000-4000-8000-000000000003";
const room = "10000000-0000-4000-8000-000000000010";
const email = "fixture@example.invalid";
const sha = s => createHash("sha256").update(s).digest("hex");
const fixture = () => {
  const calls = [];
  const policy = createPrayersPolicy({ owner: sha(owner), guest: sha(guest), room: sha(room), email: sha(email) },
    async (req, opt) => { calls.push(req); assert.equal(opt.redirect, "error"); return new Response("ok"); });
  const fetch = (path, method = "GET", body) => policy.fetch(new URL(path, PRAYERS_ORIGIN), {
    method, body: body ? JSON.stringify(body) : undefined,
  }).then(result => result.status);
  return { calls, policy, fetch };
};

test("only owner sign-in, refresh and local logout can leave the device", async () => {
  const { calls, fetch } = fixture();
  const password = "/auth/v1/token?grant_type=password";
  assert.equal(await fetch(password, "POST", { email: "  Fixture@Example.Invalid  ", password: "fake" }), 200);
  assert.equal(await fetch(password, "POST", { email: "outsider@example.invalid" }), 403);
  assert.equal(await fetch("/auth/v1/token?grant_type=refresh_token", "POST", { refresh_token: "fake" }), 200);
  assert.equal(await fetch("/auth/v1/signup", "POST", { email }), 403);
  assert.equal(await fetch("/auth/v1/recover", "POST", { email }), 403);
  assert.equal(await fetch("/auth/v1/user", "PUT", {}), 403);
  assert.equal(await fetch("/auth/v1/user"), 200);
  assert.equal(await fetch("/auth/v1/logout?scope=global", "POST"), 403);
  assert.equal(await fetch("/auth/v1/logout?scope=local", "POST"), 200);
  assert.equal(await fetch("https://other.supabase.co/auth/v1/user"), 403);
  assert.equal(calls.length, 4);
});

test("only the pinned owner, private room and exactly two verified accounts authorize live audio", async () => {
  const { policy, fetch } = fixture();
  const discovery = "/rest/v1/community_groups?select=id%2Cname&name=eq.Prayers";
  const roster = "/rest/v1/community_group_members?select=user_id&group_id=eq." + room;
  assert.equal(await fetch(discovery), 403);
  assert.equal(await policy.verifyOwner(guest), false);
  assert.equal(await policy.verifyOwner(owner), true);
  assert.equal(await fetch(discovery), 200);
  assert.equal(await fetch(discovery.replace("Prayers", "General")), 403);
  assert.equal(await fetch(discovery + "&limit=1"), 403);
  assert.equal(await fetch(roster), 403);
  assert.equal(await policy.verifyRoom(third), false);
  assert.equal(await policy.verifyRoom(room), true);
  assert.equal(await fetch(roster), 200);
  assert.equal(policy.allowsRoom(room, owner), false);
  for (const invalid of [[owner], [owner, third], [owner, guest, third], [guest, guest]]) {
    assert.equal(await policy.verifyRoster(invalid), false);
    assert.equal(policy.allowsRoom(room, owner), false);
  }
  assert.equal(await policy.verifyRoster([guest, owner]), true);
  assert.equal(policy.allowsRoom(room, owner), true);
  assert.equal(policy.allowsRoom(third, owner), false);
  assert.equal(policy.allowsRoom(room, guest), false);
  policy.reset();
  assert.equal(policy.allowsRoom(room, owner), false);
});

test("verified audio mode still rejects admin, messages, notifications, extra rooms and requests to other users", async () => {
  const { policy, fetch } = fixture();
  assert.equal(await policy.verifyOwner(owner), true);
  assert.equal(await policy.verifyRoom(room), true);
  assert.equal(await policy.verifyRoster([owner, guest]), true);
  assert.equal(await fetch("/rest/v1/profiles?select=id,avatar_url,username&id=in.(" + owner + "," + guest + ")"), 200);
  assert.equal(await fetch("/rest/v1/profiles?select=id,avatar_url,username&id=in.(" + third + ")"), 403);
  assert.equal(await fetch("/rest/v1/community_blocks?select=blocked_id&blocker_id=eq." + third), 403);
  assert.equal(await fetch("/rest/v1/community_group_members?select=user_id&group_id=eq." + third), 403);
  assert.equal(await fetch("/rest/v1/community_messages", "POST", { group_id: room }), 403);
  assert.equal(await fetch("/functions/v1/community-push", "POST", { kind: "call", group_id: room }), 403);
  assert.equal(await fetch("/functions/v1/abba-mobile-bridge-staging", "POST", {}), 403);
  assert.equal(await fetch("/rest/v1/rpc/prayer_room_controls", "POST", { _room: room }), 200);
  assert.equal(await fetch("/rest/v1/rpc/prayer_room_controls", "POST", { _room: third }), 403);
  assert.equal(await fetch("/rest/v1/rpc/prayer_room_moderate", "POST", { _room: room }), 403);
  assert.equal(await fetch("/rest/v1/community_blocks", "POST", { blocker_id: owner, blocked_id: guest }), 403);
  assert.equal(await fetch("/rest/v1/rpc/prayer_room_controls", "POST", { _room: room, other: true }), 403);
});

test("controlled upload fails closed for main, public distribution, reused run or altered origin", () => {
  const request = {
    event: "workflow_dispatch", ref: "refs/heads/test/ios-audio-readiness-2027", upload: "true",
    distribution: "internal", isolatedApproval: "false", installFirst: "false", controlled: "true",
    attempt: "1", visibility: "public",
  };
  assert.doesNotThrow(() => assertPrayersBuild(request));
  for (const [key, value] of Object.entries({ event: "push", ref: "refs/heads/main", upload: "false", distribution: "external-preparation", isolatedApproval: "true", installFirst: "true", controlled: "false", attempt: "2", visibility: "private" })) {
    assert.throws(() => assertPrayersBuild({ ...request, [key]: value }), /Refusing/);
  }
  const valid = 'VITE_SUPABASE_URL="' + PRAYERS_ORIGIN + '"\nVITE_SUPABASE_PUBLISHABLE_KEY="sb_publishable_fixture"\n';
  assert.doesNotThrow(() => assertPrayersOrigin(valid, {}));
  assert.throws(() => assertPrayersOrigin(valid.replace(PRAYERS_ORIGIN, "https://other.supabase.co"), {}));
  assert.throws(() => assertPrayersOrigin(valid.replace("sb_publishable_", "sb_secret_"), {}));
  assert.throws(() => assertPrayersOrigin(valid, { VITE_SUPABASE_URL: PRAYERS_ORIGIN }));
});
