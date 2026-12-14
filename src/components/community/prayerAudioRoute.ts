import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export const nativePrayerAudio = Capacitor.getPlatform() === "ios";
export const prayerAudioRoute = registerPlugin<{
  prepare(): Promise<void>;
  routes(): Promise<{ selected: string; currentOutput?: "receiver" | "speaker" | "bluetooth" | "headphones" | "other" | "none"; options: { id: string; name: string; kind: "automatic" | "phone" | "speaker" | "bluetooth" | "headphones" }[] }>;
  select(options: { route: string }): Promise<void>;
  reset(): Promise<void>;
  presentContact(options: { name: string }): Promise<void>;
  startSystemCall(options: { name: string }): Promise<{ id: string }>;
  endSystemCall(options: { id: string }): Promise<void>;
  requestSystemMute(options: { id: string; muted: boolean }): Promise<void>;
  completeSystemMute(options: { actionID: string; applied: boolean }): Promise<{ accepted: boolean }>;
  addListener(event: "systemCallEnded" | "systemMuteTimedOut", callback: (event: { id: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: "systemMute", callback: (event: { id: string; actionID: string; muted: boolean }) => void): Promise<PluginListenerHandle>;
  addListener(event: "routeChanged" | "systemAudioActivated", callback: () => void): Promise<PluginListenerHandle>;
  addListener(event: "interrupted", callback: (event: { ended: boolean }) => void): Promise<PluginListenerHandle>;
}>("PrayerAudioRoute");
