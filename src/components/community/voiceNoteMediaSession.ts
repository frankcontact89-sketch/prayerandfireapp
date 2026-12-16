import { OFFICIAL_PRAYER_FIRE_LOGO } from "../../lib/prayerFireBrand";

let currentOwner: symbol | undefined;
const actions = ["play", "pause", "seekto", "seekbackward", "seekforward"] as const;

/** Advertise an actual user-started recording, never a live room or its microphone. */
export function bindVoiceNoteMediaSession(audio: HTMLAudioElement, title: string) {
  const media = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
  if (!media || typeof MediaMetadata !== "function") return () => {};
  const owner = Symbol("voice-note");
  const assign = (name: typeof actions[number], handler: MediaSessionActionHandler | null) => {
    try { media.setActionHandler(name, handler); } catch { /* Some platforms omit certain controls. */ }
  };
  const finiteDuration = () => Number.isFinite(audio.duration) && audio.duration > 0;
  const sync = () => {
    if (currentOwner !== owner) return;
    try {
      media.playbackState = audio.paused ? "paused" : "playing";
      if (finiteDuration() && Number.isFinite(audio.currentTime) && audio.playbackRate > 0) {
        media.setPositionState({
          duration: audio.duration,
          position: Math.max(0, Math.min(audio.duration, audio.currentTime)),
          playbackRate: audio.playbackRate,
        });
      } else media.setPositionState();
    } catch { /* Metadata support does not imply position support. */ }
  };
  const seek = (time: number) => {
    if (currentOwner !== owner || !finiteDuration() || !Number.isFinite(time)) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration, time));
    sync();
  };
  const take = () => {
    if (currentOwner === owner) { sync(); return; }
    currentOwner = owner;
    try {
      media.metadata = new MediaMetadata({
        title, artist: "Prayer & Fire",
        artwork: [{src: new URL(OFFICIAL_PRAYER_FIRE_LOGO, location.origin).href, type: "image/webp"}],
      });
    } catch { /* Audio playback is independent of the system surface. */ }
    assign("play", () => { if (currentOwner === owner) void audio.play().catch(() => {}); });
    assign("pause", () => { if (currentOwner === owner) audio.pause(); });
    assign("seekto", event => { if (event.seekTime !== undefined) seek(event.seekTime); });
    assign("seekbackward", event => seek(audio.currentTime - (event.seekOffset ?? 10)));
    assign("seekforward", event => seek(audio.currentTime + (event.seekOffset ?? 10)));
    sync();
  };
  const release = () => {
    if (currentOwner !== owner) return;
    currentOwner = undefined;
    for (const action of actions) assign(action, null);
    try { media.setPositionState(); } catch { /* optional operation */ }
    try { media.metadata = null; media.playbackState = "none"; } catch { /* optional operation */ }
  };
  const updates = ["pause", "durationchange", "seeked", "ratechange"] as const;
  audio.addEventListener("play", take);
  for (const event of updates) audio.addEventListener(event, sync);
  for (const event of ["ended", "error", "emptied"]) audio.addEventListener(event, release);
  if (!audio.paused && !audio.ended) take();
  return () => {
    audio.removeEventListener("play", take);
    for (const event of updates) audio.removeEventListener(event, sync);
    for (const event of ["ended", "error", "emptied"]) audio.removeEventListener(event, release);
    release();
  };
}
