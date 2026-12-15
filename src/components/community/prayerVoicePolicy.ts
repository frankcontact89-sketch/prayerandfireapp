type VoicePolicy = {
  ownMuted: boolean;
  requested: boolean;
  requests: Set<string>;
  individuallyMuted: Set<string>;
  allMuted: boolean;
  exceptions: Set<string>;
};
const ids = (value: unknown) => Array.isArray(value) && value.every(id => typeof id === "string");

export function readPrayerVoicePolicy(value: unknown): VoicePolicy | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.voice_version !== 1 || typeof v.mic_muted !== "boolean" || typeof v.voice_requested !== "boolean"
     || typeof v.mute_all_active !== "boolean" || !ids(v.voice_requests) || !ids(v.mic_muted_users) || !ids(v.mute_all_exempt_users)) return null;
  return {
    ownMuted: v.mic_muted, requested: v.voice_requested, requests: new Set(v.voice_requests as string[]),
    individuallyMuted: new Set(v.mic_muted_users as string[]), allMuted: v.mute_all_active,
    exceptions: new Set(v.mute_all_exempt_users as string[]),
  };
}

export function isPrayerPeerMuted(policy: VoicePolicy | null, id: string) {
  return !!policy && (policy.individuallyMuted.has(id) || (policy.allMuted && !policy.exceptions.has(id)));
}

export type PrayerVoicePolicy = NonNullable<ReturnType<typeof readPrayerVoicePolicy>>;
