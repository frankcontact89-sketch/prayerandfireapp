import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { verifyStaging } from "../scripts/testflight-staging-auth.mjs";

const host = "aaaaaaaaaaaaaaaaaaaa";
const group = "01234567-abcd-1234-4321-0123456789ab";
const config = { origin: `https://${host}.supabase.co`, ref: host, key: "sb_publishable_mockfixture",
  group, passwordA: "synthetic-only-a-01234", passwordB: "synthetic-only-b-01234" };
const ids = ["01234567-abcd-1234-4321-0123456789a1", "01234567-abcd-1234-4321-0123456789a2"];

function fixture({ rejectLogin, missingCommunity, visitorAllowed = false, roomDenied = false } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ path: url.pathname, method: init.method });
    assert.equal(url.origin, config.origin);
    assert.equal(init.redirect, "error");
    if (url.pathname === "/auth/v1/health") return Response.json({});
    if (url.pathname === "/auth/v1/token") {
      const account = JSON.parse(init.body);
      const slot = account.email === "pf-qa-a@example.invalid" ? 0 : 1;
      assert.equal(account.email, `pf-qa-${slot ? "b" : "a"}@example.invalid`);
      assert.equal(account.password, slot ? config.passwordB : config.passwordA);
      if (rejectLogin && slot) return new Response(null, { status: 400 });
      return Response.json({ access_token: `token-${slot}`, user: { id: ids[slot], email: account.email } });
    }
    if (url.pathname === "/rest/v1/rpc/prayer_room_controls") {
      assert.equal(JSON.parse(init.body)._room, group);
      if (!init.headers.Authorization) return new Response(null, { status: visitorAllowed ? 200 : 401 });
      if (roomDenied && init.headers.Authorization.endsWith("1")) return new Response(null, { status: 403 });
      return Response.json({ admin: false, moderator: false, removed_users: [] });
    }
    const slot = Number(init.headers.Authorization.at(-1));
    if (url.pathname === "/auth/v1/user") return Response.json({ id: ids[slot] });
    if (url.pathname === "/rest/v1/community_group_members") {
      assert.equal(url.searchParams.get("group_id"), "eq." + group);
      assert.equal(url.searchParams.get("user_id"), "eq." + ids[slot]);
      return Response.json(missingCommunity ? [] : [{ user_id: ids[slot] }]);
    }
    if (url.pathname === "/auth/v1/logout") {
      assert.equal(url.searchParams.get("scope"), "local");
      return new Response(null, { status: 204 });
    }
    throw Error("Unexpected request");
  };
  return { fetch, calls };
}

test("allows only verified public HTTPS, two distinct logins and Community access", async () => {
  const f = fixture();
  await verifyStaging(config, f.fetch);
  assert.deepEqual(f.calls.filter(x => x.path === "/auth/v1/logout").map(x => x.method), ["POST", "POST"]);
});

test("refuses Tailscale, existing projects, other origins and privileged keys without sending credentials", async () => {
  let calls = 0;
  for (const override of [{ origin: "https://lab.test.ts.net" }, { origin: "http://" + host + ".supabase.co" },
    { origin: "https://retired-18840.app.github.dev" },
    { ref: "xikmhnulxksadgvzajdk", origin: "https://xikmhnulxksadgvzajdk.supabase.co" },
    { ref: "yufzlqcuvmirniruwyio", origin: "https://yufzlqcuvmirniruwyio.supabase.co" },
    { ref: "yecywtxbuhfukergbwfc", origin: "https://yecywtxbuhfukergbwfc.supabase.co" },
    { key: "sb_secret_mockkey" }]) {
    await assert.rejects(verifyStaging({ ...config, ...override }, async () => { calls++; }));
  }
  assert.equal(calls, 0);
});

test("one successful login is insufficient, and its session is cleaned up", async () => {
  const f = fixture({ rejectLogin: true });
  await assert.rejects(verifyStaging(config, f.fetch), /Synthetic sign-in/);
  assert.equal(f.calls.filter(x => x.path === "/auth/v1/logout").length, 1);
});

test("blocks upload when Auth works but the private Community membership is missing", async () => {
  const f = fixture({ missingCommunity: true });
  await assert.rejects(verifyStaging(config, f.fetch), /Missing QA group membership/);
  assert.equal(f.calls.filter(x => x.path === "/auth/v1/logout").length, 1);
});


test("refuses a private room accessible to visitors before sending test credentials", async () => {
  const f = fixture({ visitorAllowed: true });
  await assert.rejects(verifyStaging(config, f.fetch), /Anonymous Prayer Room access was not rejected/);
  assert.ok(!f.calls.some(x => x.path === "/auth/v1/token"));
});

test("both isolated accounts must be able to load private Prayer Room controls", async () => {
  const f = fixture({ roomDenied: true });
  await assert.rejects(verifyStaging(config, f.fetch), /Authenticated private Prayer Room controls/);
  assert.equal(f.calls.filter(x => x.path === "/auth/v1/logout").length, 2);
});

test("shipping defaults keep the original Supabase; TestFlight has no Codespaces fallback", async () => {
  const production = await readFile(new URL("../.env.production", import.meta.url), "utf8");
  assert.match(production, /^VITE_SUPABASE_URL="https:\/\/xikmhnulxksadgvzajdk\.supabase\.co"$/m, "original deployment origin changed");
  const workflow = await readFile(new URL("../.github/workflows/testflight-upload.yml", import.meta.url), "utf8");
  assert.doesNotMatch(workflow, /PF_CODESPACE_QA_ORIGIN|testflight-codespace-readiness|app\.github\.dev/i);
  assert.equal((workflow.match(/run: node scripts\/testflight-staging-auth\.mjs/g) || []).length, 2);
  assert.match(workflow, /VITE_SUPABASE_URL: .+vars\.PF_STAGING_SUPABASE_URL.+https:\/\/pf-compile-only\.invalid/);
  assert.match(workflow, /STAGE_URL: .+vars\.PF_STAGING_SUPABASE_URL/);
  assert.match(workflow, /assertStagingTarget\(\{/);
});
