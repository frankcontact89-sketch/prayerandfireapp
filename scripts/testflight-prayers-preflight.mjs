import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifiedGet } from "./testflight-readonly.mjs";
export const origin = "https://xikmhnulxksadgvzajdk.supabase.co";

export function assertPrayersBuild({ event, ref, upload, distribution, isolatedApproval, installFirst, controlled, attempt, visibility }) {
  assert.deepEqual({ event, ref, upload, distribution, isolatedApproval, installFirst, controlled, attempt, visibility }, {
    event: "workflow_dispatch", ref: "refs/heads/test/ios-audio-readiness-2027", upload: "true",
    distribution: "internal", isolatedApproval: "false", installFirst: "false", controlled: "true",
    attempt: "1", visibility: "public",
  }, "Refusing an unapproved controlled internal upload");
}

export function assertPrayersOrigin(contents, env = process.env) {
  const read = key => contents.match(new RegExp('^' + key + '="([^"\\r\\n]+)"$', 'm'))?.[1];
  assert.ok(!env.VITE_SUPABASE_URL && !env.VITE_SUPABASE_PUBLISHABLE_KEY, "No Supabase environment override is allowed");
  assert.equal(read("VITE_SUPABASE_URL"), origin);
  const key = read("VITE_SUPABASE_PUBLISHABLE_KEY");
  assert.ok(/^sb_publishable_[\w-]+$/.test(key ?? ""), "Expected an unprivileged publishable key");
  return key;
}

if (["--check", "--policy-only"].includes(process.argv[2])) {
  const e = process.env;
  assertPrayersBuild({
    event: e.GITHUB_EVENT_NAME, ref: e.GITHUB_REF, upload: e.PF_UPLOAD, distribution: e.PF_DISTRIBUTION,
    isolatedApproval: e.PF_STAGING_READY, installFirst: e.PF_INSTALL_FIRST, controlled: e.PF_PRAYERS_INTERNAL,
    attempt: e.GITHUB_RUN_ATTEMPT, visibility: e.PF_VISIBILITY,
  });
  const key = assertPrayersOrigin(readFileSync(".env.production", "utf8"));
  if (process.argv[2] === "--check") {
    await verifiedGet(origin + "/auth/v1/health", { apikey: key }, { label: "Original Supabase health" });
    console.log("Authorized internal-only profile and original Supabase HTTPS verified. No account data requested.");
  } else {
    console.log("Authorized internal-only profile and pinned original Supabase configuration verified offline.");
  }
}
