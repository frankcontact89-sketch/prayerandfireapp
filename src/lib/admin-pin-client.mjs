// Local, unconnected client adapter. Only a configured trusted HTTPS endpoint
// may be supplied as invoke; never use a URL from user/content or log payloads.
const uuid = value => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const digits = value => typeof value === "string" && /^[0-9]{6}$/.test(value);
const tokenShape = value => typeof value === "string" && value.length <= 8192 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(value);
export function makeAdminPinClient({session, device, invoke}) {
  const get = async () => {
    const s = await session();
    if (!tokenShape(s?.access_token) || !uuid(s?.user?.id)) return null;
    try {
      // This is a client-side session-continuity guard, not JWT verification.
      const raw = s.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const claim = JSON.parse(atob(raw));
      return claim.sub === s.user.id && uuid(claim.session_id)
        ? {uid: s.user.id, sid: claim.session_id, token: s.access_token} : null;
    } catch { return null; }
  };
  return async ({purpose,pin,otp,factor}) => {
    if (!["unlock","setup","change","recover"].includes(purpose) || !digits(pin)
      || (purpose !== "unlock" && (!uuid(factor) || !digits(otp)))) return false;
    try {
      const a = await get();
      if (!a) return false;
      const key = await device.getOrCreateKey({account:a.uid});
      if (typeof key?.deviceId !== "string" || !/^[a-f0-9]{64}$/.test(key.deviceId)
        || (purpose !== "unlock" && typeof key.publicKey !== "string")) return false;
      const current = async () => {
        const b = await get();
        return b?.uid === a.uid && b?.sid === a.sid ? b : null;
      };
      let b = await current();
      if (!b) return false;
      const t = await invoke(b.token, {operation:"begin",purpose,device:key.deviceId,
        ...(purpose === "unlock" ? {} : {publicKey:key.publicKey,factor})});
      if (t?.ok !== true || !uuid(t.attempt) || typeof t.nonce !== "string" || !/^[\w-]{43}$/.test(t.nonce)) return false;
      const wire = JSON.stringify(["Prayer & Fire administrator device proof v1",a.uid,a.sid,key.deviceId,t.nonce]);
      const signed = await device.signChallenge({account:a.uid,challenge:wire});
      b = await current();
      if (!b || typeof signed?.signature !== "string" || signed.signature.length > 100) return false;
      const result = await invoke(b.token, {operation:"finish",purpose,attempt:t.attempt,nonce:t.nonce,
        signature:signed.signature,pin,...(purpose === "unlock" ? {} : {otp})});
      return result?.ok === true && !!(await current());
    } catch { return false; }
  };
}
