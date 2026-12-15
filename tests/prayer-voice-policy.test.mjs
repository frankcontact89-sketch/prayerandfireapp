import assert from "node:assert/strict";
import test from "node:test";
import { isPrayerPeerMuted, readPrayerVoicePolicy } from "../src/components/community/prayerVoicePolicy.ts";
const state = { voice_version: 1, mic_muted: false, voice_requested: false, voice_requests: ["pending"],
  mic_muted_users: ["individual"], mute_all_active: true, mute_all_exempt_users: ["grant", "individual", "leader"] };
test("authoritative individual mute wins over room exemptions, and does not affect permission to listen", () => {
  const parsed = readPrayerVoicePolicy(state);
  assert.equal(parsed.ownMuted, false);
  assert.equal(isPrayerPeerMuted(parsed, "individual"), true);
  assert.equal(isPrayerPeerMuted(parsed, "ungranted"), true);
  assert.equal(isPrayerPeerMuted(parsed, "grant"), false);
  assert.equal(isPrayerPeerMuted(parsed, "leader"), false);
});
test("old or malformed responses cannot open the moderation UI", () => {
  assert.equal(readPrayerVoicePolicy({ moderator: true, admin: true }), null);
  assert.equal(readPrayerVoicePolicy({ ...state, mic_muted_users: "individual" }), null);
  assert.equal(isPrayerPeerMuted(null, "other"), false);
});
