import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const reserved = new Set([
  "xikmhnulxksadgvzajdk", // Prayer & Fire production
  "yecywtxbuhfukergbwfc", // Ministry websites
  "mecpjpiujempaujuqyzy", "ceyybomfkjyqtjzozqoc",
  "shmedtifpiirlymeuukc", "oetqpcffhujurruxvffd", // Other existing projects
]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function verifyStaging({ origin, ref, key, group, passwordA, passwordB }, request = fetch) {
  assert.ok(/^[a-z0-9]{20}$/.test(ref) && !reserved.has(ref) &&
    origin === `https://${ref}.supabase.co`, "Expected the approved, separate Supabase HTTPS staging project");
  assert.ok(uuid.test(group), "Private QA community group is not configured");
  assert.ok(passwordA?.length >= 16 && passwordB?.length >= 16 && passwordA !== passwordB,
    "Two independent synthetic QA credentials are required");
  if (!/^sb_publishable_[a-zA-Z0-9_-]{10,}$/.test(key)) {
    let valid = false;
    try {
      const claims = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
      valid = claims.role === "anon" && claims.ref === ref;
    } catch {}
    assert.ok(valid, "Expected the staging publishable key or a matching anon key");
  }
  const call = async (path, { method = "GET", body, token } = {}) => {
    const url = new URL(path, origin);
    assert.ok(url.origin === origin, "Staging request origin mismatch");
    return await request(url, {
      method, redirect: "error", signal: AbortSignal.timeout(9000),
      headers: { apikey: key, ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  };
  const expectOk = (response, step) => {
    if (!response.ok) throw new Error(step + " failed (HTTP " + response.status + ")");
    return response;
  };
  expectOk(await call("/auth/v1/health"), "External HTTPS health probe");
  const verifyAccount = async (email, password) => {
    const response = expectOk(await call("/auth/v1/token?grant_type=password", {
      method: "POST", body: { email, password },
    }), "Synthetic sign-in");
    const { access_token: token, user } = await response.json();
    try {
      assert.ok(token && uuid.test(user?.id) && user?.email === email, "Synthetic Auth session mismatch");
      const who = await expectOk(await call("/auth/v1/user", { token }), "Session verification").json();
      assert.ok(who.id === user.id, "Staging session identity mismatch");
      const members = await expectOk(await call(
        "/rest/v1/community_group_members?select=user_id&user_id=eq." + user.id + "&group_id=eq." + group,
        { token }), "Signed-in Community read").json();
      assert.ok(members.length === 1 && members[0].user_id === user.id, "Missing QA group membership");
      return user.id;
    } finally {
      if (token) expectOk(await call("/auth/v1/logout?scope=local", { method: "POST", token }),
        "Synthetic session cleanup");
    }
  };
  const a = await verifyAccount("pf-qa-a@example.invalid", passwordA);
  const b = await verifyAccount("pf-qa-b@example.invalid", passwordB);
  assert.ok(a !== b, "Expected two distinct accounts");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const e = process.env;
  try {
    await verifyStaging({ origin: e.PF_STAGE_URL, ref: e.PF_STAGE_REF, key: e.PF_STAGE_KEY,
      group: e.PF_STAGE_QA_GROUP, passwordA: e.PF_STAGE_QA_PASSWORD_A, passwordB: e.PF_STAGE_QA_PASSWORD_B });
    console.log("PASS: public HTTPS, two distinct staging logins, and authenticated Community access.");
  } catch {
    // No response bodies, network URLs, account identifiers or secret values in build logs.
    console.error("FAIL: the staging HTTPS/Auth/Community release gate did not pass. No beta should be uploaded.");
    process.exitCode = 1;
  }
}
