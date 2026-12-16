import assert from "node:assert/strict";
import test from "node:test";
import { checkFullProfile, originalProject, verifyPackagedAssets } from "../scripts/testflight-full-profile.mjs";

const origin = "https://" + originalProject + ".supabase.co";
const key = "sb_publishable_fixture";
const env = `VITE_SUPABASE_PROJECT_ID="${originalProject}"
VITE_SUPABASE_URL="${origin}"
VITE_SUPABASE_PUBLISHABLE_KEY="${key}"`;
test("a full candidate uses the canonical public-key profile; cannot silently switch backend", () => {
  assert.equal(checkFullProfile(env), key);
  assert.throws(() => checkFullProfile(env.replace(origin, "https://alternate.supabase.co")));
  assert.throws(() => checkFullProfile(env.replace(key, "sb_secret_fixture")));
  assert.throws(() => checkFullProfile(env + '\nVITE_PF_PRAYERS_INTERNAL="1"'));
});
test("release assets require the original target and reject temporary or diagnostic origins", () => {
  const assets = [`newClient("${origin}","${key}")`];
  verifyPackagedAssets(assets, key);
  assert.throws(() => verifyPackagedAssets([], key));
  for (const url of ["https://box.ts.net/auth", "https://box.app.github.dev", "https://pf-compile-only.invalid", "https://pf-audio-testflight.invalid"]) {
    assert.throws(() => verifyPackagedAssets([...assets, `f("${url}")`], key));
  }
});

test("packaged assets reject private keys and legacy service-role tokens without printing them", () => {
  const publicKey="sb_publishable_test-fixture";
  const validOrigin="https://xikmhnulxksadgvzajdk.supabase.co";
  const bundle=validOrigin+" "+publicKey;
  assert.doesNotThrow(()=>verifyPackagedAssets([bundle],publicKey));
  assert.throws(()=>verifyPackagedAssets([bundle,"sb_secret_"+"syntheticFixture"],publicKey), /private backend credential/);
  const jwt=role=> [Buffer.from(JSON.stringify({alg:"HS256"})).toString("base64url"), Buffer.from(JSON.stringify({role})).toString("base64url"),"signature"].join(".");
  assert.throws(()=>verifyPackagedAssets([bundle,jwt("service_role")],publicKey),/privileged backend credential/);
  assert.doesNotThrow(()=>verifyPackagedAssets([bundle,jwt("anon")],publicKey));
});
