// Presence carries only a recent timestamp. No audio or recording leaves this helper.
const HOLD_MS = 650;
const HEARTBEAT_MS = 2200;
export function createPrayerSpeakingPresence() {
  let lastVoice: number | undefined;
  let lastSent: number | undefined;
  return {
    sample({ now, micLive, voice }: { now: number; micLive: boolean; voice: boolean }) {
      if (!micLive) lastVoice = undefined;
      else if (voice) lastVoice = now;
      const active = lastVoice !== undefined && now - lastVoice < HOLD_MS;
      if (active) {
        if (lastSent === undefined || now - lastSent >= HEARTBEAT_MS) {
          lastSent = now;
          return { changed: true, speakingAt: now };
        }
      } else if (lastSent !== undefined) {
        lastSent = undefined;
        return { changed: true, speakingAt: undefined };
      }
      return { changed: false, speakingAt: lastSent };
    },
    clear() { lastVoice = undefined; lastSent = undefined; },
  };
}
