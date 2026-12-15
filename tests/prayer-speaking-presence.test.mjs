import assert from "node:assert/strict";
import test from "node:test";
import { createPrayerSpeakingPresence } from "../src/components/community/prayerSpeakingPresence.ts";

test("muted or silent entrants cannot announce speaking", () => {
  const s = createPrayerSpeakingPresence();
  assert.deepEqual(s.sample({ now: 1000, micLive: false, voice: true }), { changed: false, speakingAt: undefined });
  assert.deepEqual(s.sample({ now: 1100, micLive: true, voice: false }), { changed: false, speakingAt: undefined });
});
test("send transitions and a coarse heartbeat, clearing on pause, mute or room cleanup", () => {
  const s = createPrayerSpeakingPresence();
  const sample = (now, micLive, voice) => s.sample({ now, micLive, voice });
  assert.deepEqual(sample(1000, true, true), { changed: true, speakingAt: 1000 });
  assert.deepEqual(sample(3000, true, true), { changed: false, speakingAt: 1000 });
  assert.deepEqual(sample(3200, true, true), { changed: true, speakingAt: 3200 });
  assert.deepEqual(sample(3500, true, false), { changed: false, speakingAt: 3200 });
  assert.deepEqual(sample(3851, true, false), { changed: true, speakingAt: undefined });
  assert.deepEqual(sample(4100, true, true), { changed: true, speakingAt: 4100 });
  assert.deepEqual(sample(4110, false, true), { changed: true, speakingAt: undefined });
  sample(4200, true, true); s.clear();
  assert.deepEqual(sample(4210, false, false), { changed: false, speakingAt: undefined });
});
