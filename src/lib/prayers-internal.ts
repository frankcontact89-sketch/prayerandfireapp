import { sha256 } from "js-sha256";

// This policy is compiled only into the one-off internal audio build.
export const PRAYERS_INTERNAL_MARKER = "PF_PRAYERS_INTERNAL_AUDIO_V1";
export const PRAYERS_ORIGIN = "https://xikmhnulxksadgvzajdk.supabase.co";
export const PRAYERS_NAME = "Prayers";
const pins = {
  room: "33f792510b5da439567d7b5610daff71919c846858439c6efa88e70433189f8f",
  owner: "b1047a3fdbcd62c9be0bc4df2c8f4e0aa9b27becebf56b23b56446d6c4020f06",
  guest: "a7ca34538073129c252796393344d6b4638289dc9c5db5dba624e9606b8fa921",
  email: "9983dbe7ac8f563274fd81d4f421f3224e78a0e8e20b9922ba87cfc7313bfbc8",
};
export const prayersInternal = import.meta.env?.VITE_PF_PRAYERS_INTERNAL === "1";

// WKWebView loads the bundle from a custom scheme; do not require Web Crypto.
function matches(value: string, expected: string) {
  return sha256(value.trim().toLowerCase()) === expected;
}

export function createPrayersPolicy(expected = pins, transport: typeof fetch = globalThis.fetch) {
  let ownerId: string | undefined;
  let roomId: string | undefined;
  let roster = new Set<string>();
  const reset = () => { ownerId = undefined; roomId = undefined; roster = new Set(); };
  const parameters = (query: URLSearchParams, entries: Record<string,string>) =>
    Array.from(query.entries()).length === Object.keys(entries).length &&
    Object.entries(entries).every(([key, value]) => query.get(key) === value);
  const usableRoster = () => ownerId && roomId && roster.size === 2;
  const verifyOwner = async (id: string) => {
    if (!matches(id, expected.owner)) { reset(); return false; }
    ownerId = id;
    return true;
  };
  const verifyRoom = async (id: string) => {
    if (!ownerId || !matches(id, expected.room)) return false;
    roomId = id;
    return true;
  };
  const verifyRoster = async (ids: string[]) => {
    roster.clear();
    if (!roomId || !ownerId || ids.length !== 2 || new Set(ids).size !== 2 || !ids.includes(ownerId)) return false;
    const other = ids.find(id => id !== ownerId);
    if (!other || !matches(other, expected.guest)) return false;
    roster = new Set(ids);
    return true;
  };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const u = new URL(req.url);
    const q = u.searchParams;
    const method = req.method;
    const path = u.pathname;
    let allowed = false;
    if (u.origin === PRAYERS_ORIGIN) {
      if (method === "POST" && path === "/auth/v1/token") {
        if (parameters(q, { grant_type: "refresh_token" })) allowed = true;
        if (parameters(q, { grant_type: "password" })) {
          const body = await req.clone().json().catch(() => null);
          allowed = typeof body?.email === "string" && matches(body.email, expected.email);
        }
      }
      if (method === "GET" && path === "/auth/v1/user") allowed = !u.search;
      if (method === "POST" && path === "/auth/v1/logout") allowed = parameters(q, { scope: "local" });
      if (method === "GET" && ownerId && path === "/rest/v1/community_groups") {
        allowed = parameters(q, { select: "id,name", name: "eq." + PRAYERS_NAME });
      }
      if (method === "GET" && ownerId && roomId && path === "/rest/v1/community_group_members") {
        allowed = parameters(q, { select: "user_id", group_id: "eq." + roomId });
      }
      if (method === "GET" && usableRoster() && path === "/rest/v1/community_blocks") {
        allowed = parameters(q, { select: "blocked_id", blocker_id: "eq." + ownerId });
      }
      if (method === "GET" && usableRoster() && path === "/rest/v1/profiles") {
        const ids = /^in\.\(([^()]+)\)$/.exec(q.get("id") ?? "")?.[1]?.split(",") ?? [];
        allowed = ids.length > 0 && ids.length <= 2 && ids.every(id => roster.has(id)) &&
          parameters(q, { select: "id,avatar_url,username", id: q.get("id")! });
      }
      if (method === "POST" && usableRoster() && path === "/rest/v1/rpc/prayer_room_controls" && !u.search) {
        const body = await req.clone().json().catch(() => null);
        allowed = Object.keys(body ?? {}).length === 1 && body?._room === roomId;
      }
    }
    if (!allowed) return new Response(JSON.stringify({ message: "Outside the internal audio test scope" }),
      { status: 403, headers: { "content-type": "application/json" } });
    // Never send the request on to a redirect or a different Supabase project.
    return transport(req, { redirect: "error" });
  };
  return { fetch, reset, verifyOwner, verifyRoom, verifyRoster,
    allowsRoom: (id: string, user: string) => !!usableRoster() && roomId === id && ownerId === user };
}

// Initialize only when a diagnostic caller actually needs the policy.
let diagnosticPolicy: ReturnType<typeof createPrayersPolicy> | undefined;
export function getPrayersPolicy() {
  if (!prayersInternal) throw new Error("Private Prayers policy is only available in its diagnostic build");
  return diagnosticPolicy ??= createPrayersPolicy();
}
