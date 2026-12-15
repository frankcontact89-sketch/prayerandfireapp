import { turnixCredentials } from "./turnix.ts";
// Server-side push dispatch for Prayer & Fire Community.
// Credentials (APNs key / FCM key) live ONLY in server secrets.
// Recipients are computed server-side and already exclude: the sender,
// people not in the group, muted members (including timed mutes) and
// blocked relationships (see public.community_push_targets).
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const APNS_KEY_ID = Deno.env.get("APNS_KEY_ID");
const APNS_TEAM_ID = Deno.env.get("APNS_TEAM_ID");
const APNS_PRIVATE_KEY = Deno.env.get("APNS_PRIVATE_KEY");
const APNS_BUNDLE_ID = Deno.env.get("APNS_BUNDLE_ID") ?? "com.frankcontact89.prayerandfiremobile";
const APNS_HOST = (Deno.env.get("APNS_ENV") ?? "production") === "sandbox"
  ? "https://api.sandbox.push.apple.com"
  : "https://api.push.apple.com";
const FCM_SERVER_KEY = Deno.env.get("FCM_SERVER_KEY");

const apnsConfigured = !!(APNS_KEY_ID && APNS_TEAM_ID && APNS_PRIVATE_KEY);

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let cachedJwt: { token: string; at: number } | null = null;

async function apnsJwt(): Promise<string> {
  if (cachedJwt && Date.now() - cachedJwt.at < 45 * 60 * 1000) return cachedJwt.token;
  const pem = (APNS_PRIVATE_KEY ?? "").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const raw = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", raw, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = b64url(new TextEncoder().encode(JSON.stringify({ alg: "ES256", kid: APNS_KEY_ID })));
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ iss: APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) })));
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${header}.${payload}`)),
  );
  const token = `${header}.${payload}.${b64url(sig)}`;
  cachedJwt = { token, at: Date.now() };
  return token;
}

async function sendApns(deviceToken: string, title: string, body: string, data: Record<string, string>) {
  const jwt = await apnsJwt();
  const res = await fetch(`${APNS_HOST}/3/device/${deviceToken}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${jwt}`,
      "apns-topic": APNS_BUNDLE_ID,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    },
    body: JSON.stringify({ aps: { alert: { title, body }, sound: "default", badge: 1 }, ...data }),
  });
  return { ok: res.ok, status: res.status, text: res.ok ? "" : await res.text() };
}

async function sendFcm(deviceToken: string, title: string, body: string, data: Record<string, string>) {
  const res = await fetch("https://fcm.googleapis.com/fcm/send", {
    method: "POST",
    headers: { authorization: `key=${FCM_SERVER_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ to: deviceToken, notification: { title, body }, data }),
  });
  return { ok: res.ok, status: res.status, text: res.ok ? "" : await res.text() };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "UNAUTHORIZED" }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (userErr || !user) return json({ error: "UNAUTHORIZED" }, 401);

  // Group-admin RPC policies use auth.uid(), so check as the verified caller.
  const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let payload: any = {};
  try { payload = await req.json(); } catch { /* empty body */ }

  const kind: string = ["message", "direct_message", "pinned", "invite", "call", "call_selected", "call_audience", "ice"].includes(payload?.kind) ? payload.kind : "message";
  const messageId: string | undefined = payload?.message_id;
  const groupId: string | undefined = payload?.group_id;
  const inviteUserIds: string[] = Array.isArray(payload?.user_ids) ? payload.user_ids.slice(0, 200) : [];

  let recipients: string[] = [];
  let title = "Prayer & Fire";
  let bodyText = "";
  let deepLink: Record<string, string> = {};

  const prayerCall = kind === "call" || kind === "call_selected" || kind === "call_audience";
  if (kind === "call_audience") {
    const requested = payload.group_ids;
    if (requested !== null && (!Array.isArray(requested) || requested.length < 1 ||
        requested.length > 100 || requested.some((id: unknown) => typeof id !== "string" || !uuid.test(id)))) {
      return json({ error: "BAD_REQUEST" }, 400);
    }
    const { data: allowed, error: permissionError } = await admin.from("community_admins")
      .select("user_id").eq("user_id", user.id).maybeSingle();
    if (permissionError) return json({ error: "PERMISSION_LOOKUP_FAILED" }, 503);
    if (!allowed) return json({ error: "NO_PERMISSION" }, 403);
    const { data: targets, error } = await admin.rpc("community_general_prayer_targets", {
      _caller: user.id, _groups: requested === null ? null : [...new Set(requested)],
    });
    if (error) return json({ error: "CALL_TARGETS_FAILED" }, 503);
    recipients = [...new Set<string>((targets ?? []).map((row: { user_id: string }) => row.user_id))];
    bodyText = "A prayer room is live";
    deepLink = { group_id: "community-general", kind: "call" };
  } else if (kind === "ice" || prayerCall) {
    const generalPrayerRelay = kind === "ice" && groupId === "community-general";
    if (!generalPrayerRelay) {
      if (!groupId || !uuid.test(groupId)) {
        return json({ error: "BAD_REQUEST" }, 400);
      }
      const { data: membership, error: membershipError } = await admin.from("community_group_members")
        .select("user_id").eq("group_id", groupId).eq("user_id", user.id).maybeSingle();
      if (membershipError) return json({ error: "MEMBERSHIP_LOOKUP_FAILED" }, 503);
      if (!membership) return json({ error: "NO_PERMISSION" }, 403);
    }
    if (kind === "ice") {
      return turnixCredentials(req, groupId!, user.id, Deno.env.get("TURNIX_API_TOKEN"), corsHeaders);
    }
    let selected: Set<string> | undefined;
    if (kind === "call_selected") {
      if (!Array.isArray(payload.user_ids) || payload.user_ids.length < 1 || payload.user_ids.length > 200 ||
        payload.user_ids.some((id: unknown) => typeof id !== "string" || !uuid.test(id))) {
        return json({ error: "BAD_REQUEST" }, 400);
      }
      const { data: allowed, error: permissionError } = await caller.rpc("is_group_admin", {
        _group_id: groupId, _user_id: user.id,
      });
      if (permissionError) return json({ error: "PERMISSION_LOOKUP_FAILED" }, 503);
      if (!allowed) return json({ error: "NO_PERMISSION" }, 403);
      selected = new Set(payload.user_ids.map((id: string) => id.toLowerCase()));
    }
    const { data: targets, error } = await admin.rpc("community_call_push_targets", {
      _group_id: groupId, _caller_id: user.id,
    });
    if (error) return json({ error: "CALL_TARGETS_FAILED" }, 503);
    recipients = (targets ?? []).map((target: { user_id: string }) => target.user_id)
      .filter((id: string) => !selected || selected.has(id));
    const { data: group } = await admin.from("community_groups").select("name").eq("id", groupId).maybeSingle();
    title = group?.name ?? "Prayer & Fire";
    bodyText = "A prayer room is live";
    deepLink = { group_id: groupId, kind: "call" };
  } else if (kind === "direct_message") {
    if (!messageId || !uuid.test(messageId)) return json({ error: "BAD_REQUEST" }, 400);
    if (!apnsConfigured && !FCM_SERVER_KEY) return json({ error: "PUSH_CREDENTIALS_MISSING" }, 503);
    // Actor from the verified bearer token; recipient exclusively from the committed row.
    const { data: targets, error } = await admin.rpc("claim_community_direct_push", {
      _message: messageId, _actor: user.id,
    });
    if (error) return json({ error: "DIRECT_PUSH_CLAIM_FAILED" }, 503);
    recipients = (targets ?? []).map((row: {recipient_id: string}) => row.recipient_id);
    bodyText = "You have a new private message";
    deepLink = { direct_peer_id: user.id, kind: "direct_message" };
  } else if (kind === "invite") {
    if (!groupId || !inviteUserIds.length) return json({ error: "BAD_REQUEST" }, 400);
    // Only group leaders may trigger invite pushes.
    const { data: isAdmin } = await caller.rpc("is_group_admin", { _group_id: groupId, _user_id: user.id });
    if (!isAdmin) return json({ error: "NO_PERMISSION" }, 403);
    const { data: memberRows } = await admin
      .from("community_group_members").select("user_id").eq("group_id", groupId).in("user_id", inviteUserIds);
    recipients = (memberRows ?? []).map((r: any) => r.user_id).filter((id: string) => id !== user.id);
    const { data: g } = await admin.from("community_groups").select("name").eq("id", groupId).maybeSingle();
    title = g?.name ?? "Prayer & Fire";
    bodyText = "You were added to this group";
    deepLink = { group_id: groupId };
  } else {
    if (!messageId) return json({ error: "BAD_REQUEST" }, 400);
    const { data: msg } = await admin
      .from("community_messages")
      .select("id, group_id, sender_id, body, media_type, deleted_at")
      .eq("id", messageId)
      .maybeSingle();
    if (!msg || msg.deleted_at) return json({ error: "NOT_FOUND" }, 404);

    if (kind === "message") {
      if (msg.sender_id !== user.id) return json({ error: "NO_PERMISSION" }, 403);
    } else {
      const { data: isAdmin } = await caller.rpc("is_group_admin", { _group_id: msg.group_id, _user_id: user.id });
      if (!isAdmin) return json({ error: "NO_PERMISSION" }, 403);
    }

    const { data: targets, error: targetsError } = await admin.rpc("community_push_targets", { _message_id: msg.id });
    if (targetsError) return json({ error: "MESSAGE_TARGETS_FAILED" }, 503);
    recipients = (targets ?? []).map((r: any) => r.user_id);

    const { data: g } = await admin.from("community_groups").select("name").eq("id", msg.group_id).maybeSingle();
    const { data: sender } = await admin.from("profiles").select("username, email").eq("id", msg.sender_id).maybeSingle();
    const senderName = sender?.username || sender?.email?.split("@")[0] || "Member";
    const preview = msg.body?.slice(0, 140) || (msg.media_type ? "Sent an attachment" : "");
    title = g?.name ?? "Prayer & Fire";
    bodyText = kind === "pinned" ? `📌 ${senderName}: ${preview}` : `${senderName}: ${preview}`;
    deepLink = { group_id: msg.group_id, message_id: msg.id };

    // @mentions get their own headline for the people named in the message.
    if (kind === "message" && msg.body?.includes("@")) {
      const mentioned = new Set(
        (msg.body.match(/@([\p{L}\w.]+)/gu) ?? []).map((m: string) => m.slice(1).toLowerCase()),
      );
      if (mentioned.size && recipients.length) {
        const { data: profs } = await admin.from("profiles").select("id, username, email").in("id", recipients);
        const mentionedIds = (profs ?? [])
          .filter((p: any) => {
            const handle = (p.username || p.email?.split("@")[0] || "").replace(/\s+/g, "").toLowerCase();
            return handle && mentioned.has(handle);
          })
          .map((p: any) => p.id);
        if (mentionedIds.length) {
          (deepLink as any).mentions = mentionedIds.join(",");
        }
      }
    }
  }

  if (!recipients.length) return json({ configured: apnsConfigured, recipients: 0, dispatched: 0 });

  const tokenRows: { token: string; platform?: string; locale?: string; user_id?: string }[] = [];
  // Keep PostgREST URLs bounded even when the general audience is large.
  for (let offset = 0; offset < recipients.length; offset += 100) {
   const { data: tokens, error } = await admin
    .from("user_push_tokens")
    .select((prayerCall || kind === "direct_message") ? "token, platform, user_id, locale" : "token, platform, user_id")
    .in("user_id", recipients.slice(offset, offset + 100))
    .eq("enabled", true);
   if (error) return json({ error: "PUSH_TOKEN_LOOKUP_FAILED" }, 503);
   tokenRows.push(...(tokens ?? []));
  }
  const list = [...new Map(tokenRows.map(row => [row.token, row])).values()];
  if (!apnsConfigured && !FCM_SERVER_KEY) {
    return json({
      configured: false,
      recipients: recipients.length,
      devices: list.length,
      dispatched: 0,
      reason: "PUSH_CREDENTIALS_MISSING",
      required_secrets: ["APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY", "APNS_BUNDLE_ID (optional)", "APNS_ENV (optional)"],
    });
  }

  let dispatched = 0;
  const failures: string[] = [];
  for (const row of list) {
    // Bind the tap to the owner of this installation, never to the request actor.
    if (!row.user_id) continue;
    const deviceData = { ...deepLink, recipient_id: row.user_id };
    const notificationBody = prayerCall
      ? row.locale === "es" ? "Hay una sala de oración en vivo"
        : row.locale === "pt" ? "Há uma sala de oração ao vivo" : bodyText
      : kind === "direct_message" ? row.locale === "es" ? "Tienes un mensaje privado nuevo"
        : row.locale === "pt" ? "Você tem uma nova mensagem privada" : bodyText
        : bodyText;
    try {
      const isApple = (row.platform ?? "ios") === "ios";
      if (isApple && !apnsConfigured) continue;
      if (!isApple && !FCM_SERVER_KEY) continue;
      const res = isApple
        ? await sendApns(row.token, title, notificationBody, deviceData)
        : await sendFcm(row.token, title, notificationBody, deviceData);
      if (res.ok) dispatched++;
      else {
        failures.push(`${res.status}`);
        // Apple/Google told us this device is gone → stop using it.
        // APNs BadDeviceToken can indicate an environment mismatch. Do not
        // disable a valid production installation on that ambiguous error.
        if (isApple ? res.status === 410 : /Unregistered|NotRegistered/i.test(res.text)) {
          await admin.from("user_push_tokens").update({ enabled: false }).eq("token", row.token);
        }
      }
    } catch {
      failures.push("send_failed");
    }
  }

  return json({ configured: apnsConfigured, recipients: recipients.length, devices: list.length, dispatched, failures });
});
