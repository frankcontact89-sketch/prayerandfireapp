import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const originalProject = "xikmhnulxksadgvzajdk";
const originalOrigin = "https://" + originalProject + ".supabase.co";

export function checkFullProfile(dotenv) {
  const vars = new Map();
  for (const line of dotenv.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const pair = line.match(/^([A-Z_]+)="([^"\r\n]+)"$/);
    assert.ok(pair && !vars.has(pair[1]), "Unexpected or duplicate release configuration");
    vars.set(pair[1], pair[2]);
  }
  assert.deepEqual([...vars.keys()].sort(), [
    "VITE_SUPABASE_PROJECT_ID", "VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_URL",
  ]);
  assert.equal(vars.get("VITE_SUPABASE_PROJECT_ID"), originalProject);
  assert.equal(vars.get("VITE_SUPABASE_URL"), originalOrigin);
  const key = vars.get("VITE_SUPABASE_PUBLISHABLE_KEY");
  assert.ok(/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key), "Full app must use the existing public publishable key");
  return key;
}

export function verifyPackagedAssets(contents, key) {
  for (const asset of contents) {
    assert.ok(!/sb_secret_[a-z0-9_-]{8,}/i.test(asset), "A private backend credential must never be packaged");
    for (const token of asset.matchAll(/eyJ[a-zA-Z0-9_-]+\.([a-zA-Z0-9_-]+)\.[a-zA-Z0-9_-]+/g)) {
      let claims;
      try { claims = JSON.parse(Buffer.from(token[1], "base64url").toString("utf8")); } catch { continue; }
      assert.notEqual(claims?.role, "service_role", "A privileged backend credential must never be packaged");
    }
  }
  assert.ok(contents.some(value => value.includes(originalOrigin) && value.includes(key)),
    "Original Auth origin and public key must appear together in compiled assets");
  assert.ok(contents.every(value => !/https:\/\/[^"'\s/]+(?:\.ts\.net|\.app\.github\.dev|\.trycloudflare\.com)(?=[/"'\s]|$)|pf-compile-only\.invalid|pf-audio-testflight\.invalid|sb_publishable_compile_only_fixture/i.test(value)),
    "The full candidate must not include a temporary test origin or compile-only key");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Do not access Supabase or read any application data here.
  const key = checkFullProfile(readFileSync(".env.production", "utf8"));
  assert.ok(![".env", ".env.local", ".env.production.local"].some(path => existsSync(path)),
    "The runner has an unexpected Vite environment override");
  if (process.argv[2]) {
    const assets = join(process.argv[2], "assets");
    verifyPackagedAssets(readdirSync(assets).filter(file => file.endsWith(".js"))
      .map(file => readFileSync(join(assets, file), "utf8")), key);
  }
  console.log("Existing public backend profile verified; no backend requests or writes");
}
