export const SPEAKER_TTL_MS = 5000;
const participantKey = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type PresenceEntry = { name?: string; muted?: boolean; speakingAt?: number };
export type PreviewParticipant = { id: string; name?: string; speakingAt?: number };

export function previewParticipants(state: Record<string, PresenceEntry[]>, now: number): PreviewParticipant[] {
  return Object.entries(state).filter(([id, entries]) => participantKey.test(id) && Array.isArray(entries) && entries.some(entry => entry && typeof entry === "object"))
    .map(([id, entries]) => {
      const meta = entries.filter(entry => entry && typeof entry === "object");
      const speakingAt = Math.max(0, ...meta.map(entry =>
        entry.muted === false && Number.isFinite(entry.speakingAt) &&
        entry.speakingAt! <= now && now - entry.speakingAt! < SPEAKER_TTL_MS ? entry.speakingAt! : 0));
      return { id, name: meta.find(entry => typeof entry.name === "string")?.name?.trim().slice(0, 80), speakingAt: speakingAt || undefined };
    }).sort((a, b) => a.id.localeCompare(b.id));
}

export function isPreviewSpeaker(person: PreviewParticipant, now: number) {
  return !!person.speakingAt && person.speakingAt <= now && now - person.speakingAt < SPEAKER_TTL_MS;
}
