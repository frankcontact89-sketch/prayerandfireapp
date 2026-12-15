import { normalizeCommunitySearch } from "./communitySearch";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Ban, Check, Crown, Flag, Mail, MessageSquareText, Phone, RefreshCw, Search, ShieldCheck, Trash2, User, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { supabase } from "@/integrations/supabase/client";
import type { Words } from "./i18n";
import { COUNTRY_CODES, DEFAULT_COUNTRY_CODE, toE164 } from "@/lib/phone";

const db: any = supabase;
const PUBLIC_COMMUNITY_URL = import.meta.env.VITE_PF_ISOLATED_STAGE === "1" ? `${import.meta.env.VITE_SUPABASE_URL}/community` : "https://prayerandfire.app/community";

type P = { id: string; name: string; avatar?: string | null; role?: string };
type Invite = { id: string; email: string; full_name: string | null };
type Props = { t: Words; groupId: string; mode: "add" | "admins" | "members"; canManage: boolean; onClose: () => void; onChanged: () => void };

export default function MembersModal({ t, groupId, mode, canManage, onClose, onChanged }: Props) {
  const [list, setList] = useState<P[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<P | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [confirmBlock, setConfirmBlock] = useState<P | null>(null);
  const [inviteMode, setInviteMode] = useState<"email" | "phone">("email");
  const [invitePhone, setInvitePhone] = useState("");
  const [countryCode, setCountryCode] = useState(DEFAULT_COUNTRY_CODE);
  const [ownPhone, setOwnPhone] = useState<string | null>(null);
  const [textInvitePhone, setTextInvitePhone] = useState<string | null>(null);
  const [preparedInvite, setPreparedInvite] = useState<{ phone: string; url: string; body: string } | null>(null);
  const [phoneLookupState, setPhoneLookupState] = useState<"idle" | "found" | "invite">("idle");

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const id = data.user?.id || null;
      setMeId(id);
      if (!id) return;
      const { data: own } = await db.from("user_phone_numbers").select("phone").eq("user_id", id).maybeSingle();
      setOwnPhone(own?.phone || null);
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: mems } = await db.from("community_group_members").select("user_id,role").eq("group_id", groupId);
    const memberIds = (mems || []).map((m: any) => m.user_id);

    if (mode === "admins" || mode === "members") {
      const { data: profs } = memberIds.length ? await db.from("profiles").select("id,username,avatar_url").in("id", memberIds) : { data: [] };
      const pm = new Map((profs || []).map((p: any) => [p.id, p]));
      setList(
        (mems || []).map((m: any) => {
          const p: any = pm.get(m.user_id) || {};
          return { id: m.user_id, name: p.username || "Member", avatar: p.avatar_url, role: m.role };
        })
      );
      setLoading(false);
      return;
    }

    const { data: reqs } = await db.from("community_access_requests").select("user_id").eq("status", "approved");
    const { data: ads } = await db.from("community_admins").select("user_id");
    const eligible = Array.from(new Set([...(reqs || []).map((r: any) => r.user_id), ...(ads || []).map((a: any) => a.user_id)])).filter(
      (id) => !memberIds.includes(id)
    );
    let profs: any[] = [];
    if (eligible.length) {
      const res = await db.from("profiles").select("id,username,avatar_url").in("id", eligible);
      profs = res.data || [];
    }
    if (!profs.length && eligible.length) profs = eligible.map((id) => ({ id, username: null, avatar_url: null }));
    setList(profs.map((p: any) => ({ id: p.id, name: p.username || "Member", avatar: p.avatar_url })));

    const { data: inv } = await db.from("community_group_invites").select("id,email,full_name").eq("group_id", groupId).eq("status", "pending");
    setInvites(inv || []);
    setLoading(false);
  }, [groupId, mode]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const s = normalizeCommunitySearch(q);
    if (!s) return list;
    return list.filter((p) => normalizeCommunitySearch(p.name).includes(s));
  }, [list, q]);

  const addMembers = async () => {
    if (!chosen.length || !canManage) return;
    setBusy(true);
    const { error } = await db.from("community_group_members").upsert(
      chosen.map((id) => ({ group_id: groupId, user_id: id, role: "member" })),
      { onConflict: "group_id,user_id", ignoreDuplicates: true }
    );
    setBusy(false);
    if (error) { setMsg({ kind: "err", text: error.message }); return; }
    if (import.meta.env.VITE_PF_ISOLATED_STAGE !== "1") void supabase.functions.invoke("community-push", { body: { kind: "invite", group_id: groupId, user_ids: chosen } }).catch(() => {});
    setChosen([]);
    setMsg({ kind: "ok", text: t.addedMembers });
    await load();
    onChanged();
  };

  const sendInvite = async () => {
    if (!canManage || busy) return;
    const email = inviteEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setMsg({ kind: "err", text: t.invalidEmail }); return; }
    setBusy(true);
    const { data, error } = await db.rpc("invite_group_member_by_email", { _group_id: groupId, _email: email, _full_name: inviteName.trim() || null });
    setBusy(false);
    if (error) { setMsg({ kind: "err", text: error.message.includes("NO_PERMISSION") ? t.noPermission : error.message }); return; }
    setInviteName(""); setInviteEmail(""); setShowInvite(false);
    setMsg({ kind: "ok", text: data === "added" ? t.memberAdded : data === "already_member" ? t.alreadyMemberMsg : t.inviteSent });
    await load();
    onChanged();
  };

  const invitePhoneMember = async () => {
    if (!canManage || busy) return;
    const e164 = toE164(invitePhone, countryCode);
    setTextInvitePhone(null);
    setPreparedInvite(null);
    setPhoneLookupState("idle");
    if (!e164) { setMsg({ kind: "err", text: t.invalidPhone }); return; }
    if (ownPhone === e164) { setMsg({ kind: "err", text: t.cannotSelf }); return; }
    setBusy(true);
    const { data, error } = await db.rpc("invite_group_member_by_phone", { _group_id: groupId, _phone: e164 });
    setBusy(false);
    if (error) {
      const m = String(error.message || "");
      setMsg({ kind: "err", text: m.includes("NO_PERMISSION") ? t.noPermission : m.includes("RATE_LIMITED") ? t.tooManyLookups : t.noEligibleMember });
      return;
    }
    const status = (data as any)?.status;
    if (status === "added") {
      setPhoneLookupState("found");
      setInvitePhone(""); setShowInvite(false);
      setMsg({ kind: "ok", text: t.memberAdded });
      await load();
      onChanged();
      return;
    }
    if (status === "already_member") { setPhoneLookupState("found"); setMsg({ kind: "err", text: t.alreadyMemberMsg }); return; }
    // The protected RPC returns "none" for all non-discoverable/unmatched numbers.
    if (status !== "none") {
      setMsg({ kind: "err", text: t.noPermission });
      return;
    }
    setPhoneLookupState("invite");
    setTextInvitePhone(e164);
    setMsg(null);
  };

  const shareTextInvite = async (invite: { body: string }) => {
    try {
      await Share.share({ title: "Prayer & Fire", text: invite.body, dialogTitle: t.inviteByText });
    } catch (error) {
      // Closing the native share sheet is a normal cancellation, not an error.
      if (String(error).toLowerCase().includes("cancel")) return;
      setMsg({ kind: "err", text: t.smsUnavailable });
    }
  };

  const inviteByText = async () => {
    if (!canManage || busy || !textInvitePhone) return;
    setBusy(true);
    // Create through the existing permission-checked RPC; never expose another member\'s token.
    let data: unknown = null;
    let inviteError: { message?: string } | null = null;
    try {
      const result = await db.rpc("create_group_invite_link", { _group_id: groupId });
      data = result.data;
      inviteError = result.error;
    } catch {
      inviteError = { message: t.smsUnavailable };
    }
    const token = data ? String(data) : null;
    setBusy(false);
    if (inviteError || !token) {
      setMsg({ kind: "err", text: String(inviteError?.message || "").includes("NO_PERMISSION") ? t.noPermission : String(inviteError?.message || t.smsUnavailable) });
      return;
    }
    const inviteUrl = `${PUBLIC_COMMUNITY_URL}?invite=${encodeURIComponent(token)}`;
    const body = `${t.smsInviteText} ${inviteUrl}`;
    const invite = { phone: textInvitePhone, url: inviteUrl, body };
    setPreparedInvite(invite);
    if (Capacitor.getPlatform() === "ios") {
      // Opening an SMS URL only composes a message; the user must tap Send.
      // Keep the share option available if iOS cannot handle the URL.
      const smsUrl = `sms:${invite.phone}&body=${encodeURIComponent(body)}`;
      try {
        window.location.assign(smsUrl);
      } catch {
        await shareTextInvite(invite);
      }
      return;
    }
    await shareTextInvite(invite);
  };

  const resendInvite = async (i: Invite) => {
    if (!canManage || busy) return;
    setBusy(true);
    const { error } = await db.rpc("invite_group_member_by_email", { _group_id: groupId, _email: i.email, _full_name: i.full_name });
    setBusy(false);
    if (error) { setMsg({ kind: "err", text: error.message.includes("NO_PERMISSION") ? t.noPermission : error.message }); return; }
    setMsg({ kind: "ok", text: t.inviteSent });
    await load();
  };

  const blockUser = async (p: P) => {
    setConfirmBlock(null);
    if (!meId) return;
    const { error } = await db.from("community_blocks").insert({ blocker_id: meId, blocked_id: p.id });
    if (error) { setMsg({ kind: "err", text: error.message }); return; }
    setMsg({ kind: "ok", text: t.blockedDone });
  };

  const reportUser = async (p: P) => {
    if (!meId) return;
    const { error } = await db.from("community_reports").insert({ reporter_id: meId, reported_user_id: p.id, group_id: groupId, reason: "member_report", status: "pending" });
    if (error) { setMsg({ kind: "err", text: error.message }); return; }
    setMsg({ kind: "ok", text: t.reportSent });
  };

  const cancelInvite = async (id: string) => {
    await db.from("community_group_invites").delete().eq("id", id);
    await load();
  };

  const setRole = async (userId: string, role: string) => {
    if (!canManage) return;
    const { error } = await db.from("community_group_members").update({ role }).eq("group_id", groupId).eq("user_id", userId);
    if (error) { setMsg({ kind: "err", text: t.noPermission }); return; }
    await load();
    onChanged();
  };

  const remove = async (userId: string) => {
    if (!canManage) return;
    const { error } = await db.from("community_group_members").delete().eq("group_id", groupId).eq("user_id", userId);
    setConfirmRemove(null);
    if (error) { setMsg({ kind: "err", text: t.noPermission }); return; }
    await load();
    onChanged();
  };

  return (
    <div className="fixed inset-0 z-[120] bg-background text-foreground flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <header className="shrink-0 h-14 px-3 flex items-center gap-3 border-b border-border bg-background">
        <button onClick={onClose} aria-label={t.back} className="w-10 h-10 rounded-full bg-secondary grid place-items-center"><ArrowLeft className="w-5 h-5" /></button>
        <b className="flex-1 truncate">{mode === "add" ? t.addMembers : mode === "members" ? t.currentMembers : `${t.members} & ${t.admins}`}</b>
      </header>

      <div className="shrink-0 px-4 pt-3 pb-2 bg-background">
        <div className="relative"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.searchPeople} className="w-full h-11 rounded-xl bg-secondary border border-border pl-9 pr-3 outline-none text-sm" /></div>
        {mode === "add" && <button onClick={() => setShowInvite((v) => !v)} className="mt-3 w-full h-11 rounded-xl bg-secondary border border-border text-foreground text-sm font-bold flex items-center justify-center gap-2"><Mail className="w-4 h-4" />{t.inviteByEmailOrPhone}</button>}
        {mode === "add" && showInvite && <div className="mt-3 rounded-2xl bg-card border border-border p-3">
          <div className="flex gap-2">
            <button onClick={() => setInviteMode("email")} className={`flex-1 h-10 rounded-xl text-xs font-black flex items-center justify-center gap-2 border ${inviteMode === "email" ? "bg-[#5C061F] text-[#FFE6B2] border-[#E5BB70]" : "bg-secondary text-foreground border-border"}`}><Mail className="w-4 h-4" />{t.emailLabel}</button>
            <button onClick={() => setInviteMode("phone")} className={`flex-1 h-10 rounded-xl text-xs font-black flex items-center justify-center gap-2 border ${inviteMode === "phone" ? "bg-[#5C061F] text-[#FFE6B2] border-[#E5BB70]" : "bg-secondary text-foreground border-border"}`}><Phone className="w-4 h-4" />{t.phoneLabel}</button>
          </div>
          {inviteMode === "email" ? <>
            <p className="mt-3 text-xs text-muted-foreground">{t.inviteHint}</p>
            <input value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder={t.fullName} className="mt-2 w-full h-11 rounded-xl bg-secondary border border-border px-3 outline-none text-sm" />
            <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} inputMode="email" autoCapitalize="none" placeholder={t.emailLabel} className="mt-2 w-full h-11 rounded-xl bg-secondary border border-border px-3 outline-none text-sm" />
            <button onClick={sendInvite} disabled={busy} className="mt-3 w-full h-11 rounded-xl bg-[#5C061F] text-[#FFE6B2] font-black disabled:bg-muted disabled:text-muted-foreground">{t.sendInvite}</button>
          </> : <>
            <div className="mt-3 rounded-xl border border-border bg-secondary p-3">
              <p className="text-sm font-semibold text-foreground">
                {phoneLookupState==="invite"
                  ? t.noEligibleMember
                  : phoneLookupState==="found"
                    ? t.memberAdded
                    : t.inviteByEmailOrPhone}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {phoneLookupState==="invite"
                  ? t.phoneInviteRequired
                  : phoneLookupState==="found"
                    ? t.phoneInviteHint
                    : t.phoneInviteHint + " " + t.phoneInviteRequired}
              </p>
            </div>
            <div className="mt-2 flex gap-2">
              <select value={countryCode} onChange={(e) => { setCountryCode(e.target.value); setTextInvitePhone(null); setPreparedInvite(null); setPhoneLookupState("idle"); setMsg(null); }} aria-label={t.phoneLabel} className="h-11 rounded-xl bg-secondary border border-border px-2 outline-none text-sm text-foreground">
                {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
              </select>
              <input value={invitePhone} onChange={(e) => { setInvitePhone(e.target.value); setTextInvitePhone(null); setPhoneLookupState("idle"); setMsg(null); }} inputMode="tel" placeholder={t.phoneLabel} className="flex-1 w-full h-11 rounded-xl bg-secondary border border-border px-3 outline-none text-sm" />
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">{toE164(invitePhone, countryCode) || ""}</p>
            {!textInvitePhone ? <button onClick={invitePhoneMember} disabled={busy} className="mt-3 w-full h-11 rounded-xl bg-[#5C061F] text-[#FFE6B2] font-black disabled:bg-muted disabled:text-muted-foreground">{t.checkPhone}</button> : <div className="mt-3 rounded-xl border border-[#E5BB70]/30 bg-[#5C061F]/30 p-3"><p className="text-xs text-[#E5BB70]">{t.noEligibleMember}. {t.phoneInviteRequired}</p><button onClick={inviteByText} disabled={busy} className="mt-3 w-full h-11 rounded-xl bg-[#5C061F] text-[#FFE6B2] font-black disabled:bg-muted disabled:text-muted-foreground flex items-center justify-center gap-2"><MessageSquareText className="h-4 w-4" />{t.inviteByText}</button>{preparedInvite && <button type="button" onClick={() => shareTextInvite(preparedInvite)} className="mt-2 w-full h-10 rounded-xl border border-border text-white text-sm">{t.shareInvitation}</button>}</div>}
          </>}
        </div>}
        {msg && <div className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${msg.kind === "ok" ? "bg-[#5C061F]/30 text-[#E5BB70]" : "bg-red-500/10 text-red-300"}`}><span className="flex-1">{msg.text}</span><button onClick={() => setMsg(null)} aria-label={t.cancel}><X className="w-3.5 h-3.5" /></button></div>}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4" style={{ paddingBottom: mode === "add" ? "8px" : "calc(24px + env(safe-area-inset-bottom))" }}>
        {mode === "add" && <div className="pt-1 pb-2 text-[11px] uppercase tracking-widest text-muted-foreground font-bold">{t.availablePeople}</div>}
        {loading && <div className="py-8 text-center text-muted-foreground text-sm">…</div>}
        {!loading && !filtered.length && <div className="py-8 text-center text-muted-foreground text-sm">{t.noResults}</div>}
        {filtered.map((p) => {
          const active = chosen.includes(p.id);
          return <div key={p.id} className="flex items-center gap-3 py-2.5 border-b border-white/5">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-secondary grid place-items-center text-[#E5BB70] shrink-0">{p.avatar ? <img src={p.avatar} alt="" className="w-full h-full object-cover" /> : p.name ? <span className="font-black text-sm">{p.name[0]?.toUpperCase()}</span> : <User className="w-5 h-5" />}</div>
            <div className="flex-1 min-w-0"><div className="font-semibold text-sm truncate">{p.name}</div>{mode !== "add" ? <div className="text-[11px] text-muted-foreground flex items-center gap-1">{p.role === "owner" ? <Crown className="w-3 h-3 text-[#E5BB70]" /> : p.role === "admin" ? <ShieldCheck className="w-3 h-3 text-[#E5BB70]" /> : null}{p.role === "owner" ? t.owner : p.role === "admin" ? t.admin : t.member}</div> : null}</div>
            {mode === "add" ? <button onClick={() => setChosen((v) => (active ? v.filter((x) => x !== p.id) : [...v, p.id]))} className={`w-7 h-7 rounded-full border grid place-items-center shrink-0 ${active ? "bg-[#5C061F] border-[#E5BB70] text-[#FFE6B2]" : "border-zinc-600"}`} aria-label={p.name}>{active && <Check className="w-4 h-4" />}</button> : mode === "members" ? <div className="flex gap-2 shrink-0">{canManage && p.role !== "owner" && p.id !== meId && <button onClick={() => setRole(p.id, p.role === "admin" ? "member" : "admin")} className="px-3 h-9 rounded-full bg-[#5C061F]/40 text-[#E5BB70] text-xs font-bold border border-[#E5BB70]/30">{p.role === "admin" ? t.removeAdmin : t.makeAdmin}</button>}{canManage && p.role !== "owner" && p.id !== meId && <button onClick={() => setConfirmRemove(p)} aria-label={t.delete} className="w-9 h-9 rounded-full bg-secondary text-red-400 grid place-items-center"><Trash2 className="w-4 h-4" /></button>}{p.id !== meId && <button onClick={() => reportUser(p)} aria-label={t.report} className="w-9 h-9 rounded-full bg-secondary text-[#E5BB70] grid place-items-center"><Flag className="w-4 h-4" /></button>}{p.id !== meId && <button onClick={() => setConfirmBlock(p)} aria-label={t.block} className="w-9 h-9 rounded-full bg-secondary text-red-400 grid place-items-center"><Ban className="w-4 h-4" /></button>}</div> : mode === "admins" && canManage && p.role !== "owner" && <div className="flex gap-2 shrink-0"><button onClick={() => setRole(p.id, p.role === "admin" ? "member" : "admin")} className="px-3 h-9 rounded-full bg-[#5C061F]/40 text-[#E5BB70] text-xs font-bold border border-[#E5BB70]/30">{p.role === "admin" ? t.removeAdmin : t.makeAdmin}</button><button onClick={() => setConfirmRemove(p)} aria-label={t.delete} className="w-9 h-9 rounded-full bg-secondary text-red-400 grid place-items-center"><Trash2 className="w-4 h-4" /></button></div>}
          </div>;
        })}

        {mode === "add" && invites.length > 0 && <>
          <div className="pt-5 pb-2 text-[11px] uppercase tracking-widest text-muted-foreground font-bold">{t.pendingInvites}</div>
          {invites.map((i) => <div key={i.id} className="flex items-center gap-3 py-2.5 border-b border-white/5">
            <div className="w-10 h-10 rounded-full bg-secondary grid place-items-center text-[#E5BB70] shrink-0"><Mail className="w-4 h-4" /></div>
            <div className="flex-1 min-w-0"><div className="font-semibold text-sm truncate">{i.full_name || i.email}</div><div className="text-[11px] text-muted-foreground truncate">{i.email} · {t.pendingInvitation}</div></div>
            {canManage && <button onClick={() => resendInvite(i)} disabled={busy} aria-label={t.sendInvite} className="w-9 h-9 rounded-full bg-secondary text-[#E5BB70] grid place-items-center shrink-0"><RefreshCw className="w-4 h-4" /></button>}{canManage && <button onClick={() => cancelInvite(i.id)} aria-label={t.cancelInvite} className="w-9 h-9 rounded-full bg-secondary text-red-400 grid place-items-center shrink-0"><Trash2 className="w-4 h-4" /></button>}
          </div>)}
        </>}
      </div>

      {mode === "add" && <div className="shrink-0 px-4 pt-3 border-t border-border bg-background" style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}><button onClick={addMembers} disabled={!chosen.length || busy} className="w-full h-13 py-4 rounded-2xl bg-[#5C061F] text-[#FFE6B2] font-black disabled:bg-muted disabled:text-muted-foreground">{t.addMembers}{chosen.length ? ` (${chosen.length})` : ""}</button></div>}

      {confirmBlock && <div className="fixed inset-0 z-[140] bg-black/80 grid place-items-center px-8" onClick={() => setConfirmBlock(null)}><div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b className="text-lg">{t.block}</b><p className="mt-2 text-sm text-muted-foreground">{confirmBlock.name}</p><div className="mt-6 flex gap-3"><button onClick={() => setConfirmBlock(null)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button onClick={() => blockUser(confirmBlock)} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.block}</button></div></div></div>}

      {confirmRemove && <div className="fixed inset-0 z-[140] bg-black/80 grid place-items-center px-8" onClick={() => setConfirmRemove(null)}><div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b className="text-lg">{t.removeMember}</b><p className="mt-2 text-sm text-muted-foreground">{confirmRemove.name}</p><div className="mt-6 flex gap-3"><button onClick={() => setConfirmRemove(null)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button onClick={() => remove(confirmRemove.id)} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.delete}</button></div></div></div>}
    </div>
  );
}
