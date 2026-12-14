// Native push notifications (Capacitor). Safe no-op on the web build.
// Permission is NEVER requested at app startup: enablePush() is only called
// when the member explicitly turns Community notifications on.
import { supabase } from "@/integrations/supabase/client";

const db: any = supabase;

export const PUSH_PREF_KEY = "pf_push_enabled";
export const pushPreferred = () => localStorage.getItem(PUSH_PREF_KEY) === "1";
export const setPushPreferred = (v: boolean) => localStorage.setItem(PUSH_PREF_KEY, v ? "1" : "0");

export type PushStatus = "unsupported" | "granted" | "denied" | "error";
export type PushPermission = "granted" | "denied" | "prompt" | "unsupported" | "error";

let listenersReady = false;
const installTokenKey = (uid: string) => `pf_push_install_token:${uid}`;
let pendingOperation: Promise<void> | null = null;

type RegistrationWaiter = {
  resolve: (token: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};
let waiters: RegistrationWaiter[] = [];

const clearWaiter = (w: RegistrationWaiter) => {
  clearTimeout(w.timer);
  waiters = waiters.filter((x) => x !== w);
};
const settleToken = (token: string) => {
  const pending = [...waiters];
  waiters = [];
  pending.forEach((w) => {
    clearTimeout(w.timer);
    w.resolve(token);
  });
};
const settleError = (message: string) => {
  const pending = [...waiters];
  waiters = [];
  pending.forEach((w) => {
    clearTimeout(w.timer);
    w.reject(new Error(message));
  });
};

const core = async () => (await import("@capacitor/core")).Capacitor;
const plugin = async () => (await import("@capacitor/push-notifications")).PushNotifications;

export async function pushSupported(): Promise<boolean> {
  if (import.meta.env.VITE_PF_ISOLATED_STAGE === "1") return false;
  try {
    const Capacitor = await core();
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("PushNotifications");
  } catch {
    return false;
  }
}

export async function getPushPermission(): Promise<PushPermission> {
  if (!(await pushSupported())) return "unsupported";
  try {
    const perm = await (await plugin()).checkPermissions();
    if (perm.receive === "granted") return "granted";
    if (perm.receive === "denied") return "denied";
    return "prompt";
  } catch {
    return "error";
  }
}

export async function getPushUiState(): Promise<{
  supported: boolean;
  permission: PushPermission;
  enabled: boolean;
}> {
  const supported = await pushSupported();
  if (!supported) return { supported: false, permission: "unsupported", enabled: false };
  const permission = await getPushPermission();
  if (permission !== "granted" || !pushPreferred()) return { supported, permission, enabled: false };
  const { data: {session} } = await supabase.auth.getSession();
  const uid = session?.user.id;
  const token = uid && localStorage.getItem(installTokenKey(uid));
  if (!uid || !token) return {supported,permission,enabled:false};
  const {data, error} = await db.from("user_push_tokens").select("enabled")
    .eq("user_id",uid).eq("token",token).maybeSingle();
  if(error) throw new Error("push_status_unavailable");
  return {supported,permission,enabled:data?.enabled === true};
}

export async function openNotificationSettings(): Promise<boolean> {
  try {
    const Capacitor = await core();
    if (!Capacitor.isNativePlatform()) return false;
    if (Capacitor.getPlatform() === "ios") {
      const { registerPlugin } = await import("@capacitor/core");
      const bridge = registerPlugin<{openNotificationSettings(): Promise<{opened: boolean}>}>("PrayerAudioRoute");
      return (await bridge.openNotificationSettings()).opened;
    }
    return false;
  } catch {
    return false;
  }
}

async function platformName(): Promise<string> {
  try {
    return (await core()).getPlatform();
  } catch {
    return "web";
  }
}

async function authenticatedUserId() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("push_session_unavailable");
  return user.id;
}

async function confirmedInstallToken() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user ? localStorage.getItem(installTokenKey(session.user.id)) : null;
}

async function saveToken(uid: string, token: string, signal: AbortSignal) {
  if (signal.aborted || (await authenticatedUserId()) !== uid || signal.aborted) throw new Error("push_session_changed");
  const record = {
    user_id: uid, token, platform: await platformName(), enabled: true,
    last_seen_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  };
  const language = localStorage.getItem("pf_lang")?.slice(0, 2);
  const locale = language === "es" || language === "pt" ? language : "en";
  let result = await db.from("user_push_tokens").upsert({ ...record, locale }, { onConflict: "token" }).abortSignal(signal);
  if (!signal.aborted && (result.error?.code === "PGRST204" || result.error?.code === "42703")) {
    result = await db.from("user_push_tokens").upsert(record, { onConflict: "token" }).abortSignal(signal);
  }
  if (signal.aborted || result.error) throw new Error("push_server_registration_failed");
  localStorage.setItem(installTokenKey(uid), token);
}

/** Real device acknowledgement: only called when this device actually got the message. */
export async function ackDelivered(messageIds: string[]) {
  const ids = messageIds.filter(Boolean);
  if (!ids.length) return;
  try {
    await db.rpc("ack_message_delivery", { _message_ids: ids });
  } catch {
    /* offline — the next chat load acknowledges again */
  }
}

function openFromNotification(data: any) {
  const directPeer = data?.direct_peer_id;
  if (data?.kind === "direct_message" && typeof directPeer === "string" &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(directPeer)) {
    try { sessionStorage.setItem("pf_push_direct", directPeer); } catch { /* ignore */ }
    window.dispatchEvent(new Event("pf-push-direct"));
    if (!window.location.pathname.startsWith("/community")) window.location.assign("/community");
    return;
  }
  const groupId = data?.group_id || data?.groupId;
  const messageId = data?.message_id || data?.messageId;
  if (!groupId) return;
  const call = data?.kind === "call";
  const detail = { groupId, messageId, ...(call ? { call } : {}) };
  try {
    sessionStorage.setItem("pf_push_open", JSON.stringify(detail));
  } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent("pf-push-open", { detail }));
  if (!window.location.pathname.startsWith("/community")) {
    const q = new URLSearchParams({ group: groupId, ...(messageId ? { message: messageId } : {}), ...(call ? { call: "1" } : {}) });
    window.location.assign(`/community?${q.toString()}`);
  }
}

async function attachListeners() {
  if (listenersReady) return;
  const PushNotifications = await plugin();
  const attached: Array<{ remove(): Promise<void> }> = [];
  try {
    attached.push(await PushNotifications.addListener("registration", t => {
      if (t?.value) settleToken(t.value);
    }));
    attached.push(await PushNotifications.addListener("registrationError", () => {
      settleError("registration_failed");
    }));
    attached.push(await PushNotifications.addListener("pushNotificationReceived", n => {
      const id = n?.data?.message_id || n?.data?.messageId;
      if (id) void ackDelivered([id]);
    }));
    attached.push(await PushNotifications.addListener("pushNotificationActionPerformed", a => {
      const data = a?.notification?.data || {};
      const id = data.message_id || data.messageId;
      if (id) void ackDelivered([id]);
      openFromNotification(data);
    }));
    listenersReady = true;
  } catch (error) {
    await Promise.allSettled(attached.map(h => h.remove()));
    throw error;
  }
}

async function registerThisDevice(timeoutMs: number) {
  if (pendingOperation) return pendingOperation;
  const controller = new AbortController();
  const signal = controller.signal;
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      settleError("registration_timeout");
      reject(new Error("registration_timeout"));
    }, timeoutMs);
  });
  const operation = (async () => {
    const uid = await authenticatedUserId();
    await attachListeners();
    if (signal.aborted) throw new Error("registration_timeout");
    const native = await plugin();
    if (signal.aborted) throw new Error("registration_timeout");
    const registered = new Promise<string>((resolve, reject) => {
      const waiter: RegistrationWaiter = { resolve, reject, timer: setTimeout(() => {
        clearWaiter(waiter);
        reject(new Error("registration_timeout"));
      }, timeoutMs) };
      waiters.push(waiter);
    });
    const [token] = await Promise.all([registered, Promise.resolve().then(() => native.register())]);
    if (signal.aborted) throw new Error("registration_timeout");
    await saveToken(uid, token, signal);
  })();
  pendingOperation = Promise.race([operation, deadline]).finally(() => {
    clearTimeout(timer);
    if (waiters.length) settleError("registration_ended");
    pendingOperation = null;
  });
  return pendingOperation;
}

/** Only explicit consent prompts; enable requires APNs and server persistence. */
export async function enablePush(timeoutMs = 10000): Promise<PushStatus> {
  if (!(await pushSupported())) return "unsupported";
  try {
    const native = await plugin();
    let perm = await native.checkPermissions();
    if (perm.receive !== "granted" && perm.receive !== "denied") perm = await native.requestPermissions();
    if (perm.receive !== "granted") return "denied";
    await registerThisDevice(timeoutMs);
    setPushPreferred(true);
    return "granted";
  } catch {
    return "error";
  }
}

export async function disablePush() {
  if (import.meta.env.VITE_PF_ISOLATED_STAGE === "1") return;
  if (pendingOperation) await pendingOperation.catch(() => {});
  const uid = await authenticatedUserId();
  const token = localStorage.getItem(installTokenKey(uid));
  if (!token) throw new Error("push_device_not_identified");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const {error} = await db.from("user_push_tokens").update({enabled: false, updated_at: new Date().toISOString()})
      .eq("user_id", uid).eq("token", token).abortSignal(ctrl.signal);
    if (error || ctrl.signal.aborted) throw new Error("push_disable_failed");
    setPushPreferred(false);
    localStorage.removeItem(installTokenKey(uid));
  } finally {
    clearTimeout(timer);
  }
}

/** Release just this iPhone's registration before the normal sign-out.
 * Never block sign-out indefinitely or attempt to change another device. */
export async function releaseThisDeviceBeforeSignOut() {
  if (!(await pushSupported())) return;
  if (pendingOperation) await pendingOperation.catch(() => {});
  const { data: { session } } = await supabase.auth.getSession();
  const uid = session?.user.id;
  const token = uid && localStorage.getItem(installTokenKey(uid));
  if (!uid || !token) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const { error } = await db.from("user_push_tokens").delete()
      .eq("user_id", uid).eq("token", token).abortSignal(controller.signal);
    if (!error && !controller.signal.aborted) localStorage.removeItem(installTokenKey(uid));
  } finally {
    clearTimeout(timer);
  }
}

export async function resumePush() {
  if (!pushPreferred() || !(await pushSupported())) return;
  try {
    if (await getPushPermission() !== "granted" || !(await confirmedInstallToken())) return;
    await registerThisDevice(10000);
  } catch { /* Preserve explicit opt-in during transient outages. */ }
}

/** Reads a pending deep-link stored by a notification tap. */
export function takePushOpen(): { groupId: string; messageId?: string; call?: boolean } | null {
  try {
    const raw = sessionStorage.getItem("pf_push_open");
    if (!raw) return null;
    sessionStorage.removeItem("pf_push_open");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
