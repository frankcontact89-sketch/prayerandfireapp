import { normalizeCommunitySearch } from "./communitySearch";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Ban, Crown, Flag, Search, ShieldCheck, Trash2, User, X } from "lucide-react";
import PhoneMemberAdd from "./PhoneMemberAdd";
import { supabase } from "@/integrations/supabase/client";
import type { Words } from "./i18n";

const db: any = supabase;

type P = { id: string; name: string; avatar?: string | null; role?: string };
type Props = { t: Words; language:"en"|"es"|"pt"; groupId: string; mode: "add" | "admins" | "members"; canManage: boolean; onClose: () => void; onChanged: () => void };

export default function MembersModal(props: Props) {
  const {mode,groupId,canManage,language,onClose,onChanged}=props;
  return mode==="add"
    ? <PhoneMemberAdd key={groupId} group={groupId} allowed={canManage} language={language} onClose={onClose} onChanged={onChanged}/>
    : <Roster {...props} mode={mode}/>;
}
function Roster({t,groupId,mode,canManage,onClose,onChanged}:Omit<Props,"mode">&{mode:"admins"|"members"}) {
  const [list, setList] = useState<P[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<P | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [confirmBlock, setConfirmBlock] = useState<P | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const id = data.user?.id || null;
      setMeId(id);
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: mems } = await db.from("community_group_members").select("user_id,role").eq("group_id", groupId);
    const memberIds = (mems || []).map((m: any) => m.user_id);

      const { data: profs } = memberIds.length ? await db.from("profiles").select("id,username,avatar_url").in("id", memberIds) : { data: [] };
      const pm = new Map((profs || []).map((p: any) => [p.id, p]));
      setList(
        (mems || []).map((m: any) => {
          const p: any = pm.get(m.user_id) || {};
          return { id: m.user_id, name: p.username || "Member", avatar: p.avatar_url, role: m.role };
        })
      );
      setLoading(false);
  }, [groupId, mode]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const s = normalizeCommunitySearch(q);
    if (!s) return list;
    return list.filter((p) => normalizeCommunitySearch(p.name).includes(s));
  }, [list, q]);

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
        <b className="flex-1 truncate">{mode === "members" ? t.currentMembers : `${t.members} & ${t.admins}`}</b>
      </header>

      <div className="shrink-0 px-4 pt-3 pb-2 bg-background">
        <div className="relative"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.searchPeople} className="w-full h-11 rounded-xl bg-secondary border border-border pl-9 pr-3 outline-none text-sm" /></div>
        {msg && <div className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${msg.kind === "ok" ? "bg-[#5C061F]/30 text-[#E5BB70]" : "bg-red-500/10 text-red-300"}`}><span className="flex-1">{msg.text}</span><button onClick={() => setMsg(null)} aria-label={t.cancel}><X className="w-3.5 h-3.5" /></button></div>}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4" style={{ paddingBottom: "calc(24px + env(safe-area-inset-bottom))" }}>
        {loading && <div className="py-8 text-center text-muted-foreground text-sm">…</div>}
        {!loading && !filtered.length && <div className="py-8 text-center text-muted-foreground text-sm">{t.noResults}</div>}
        {filtered.map((p) => {
          return <div key={p.id} className="flex items-center gap-3 py-2.5 border-b border-white/5">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-secondary grid place-items-center text-[#E5BB70] shrink-0">{p.avatar ? <img src={p.avatar} alt="" className="w-full h-full object-cover" /> : p.name ? <span className="font-black text-sm">{p.name[0]?.toUpperCase()}</span> : <User className="w-5 h-5" />}</div>
            <div className="flex-1 min-w-0"><div className="font-semibold text-sm truncate">{p.name}</div><div className="text-[11px] text-muted-foreground flex items-center gap-1">{p.role === "owner" ? <Crown className="w-3 h-3 text-[#E5BB70]" /> : p.role === "admin" ? <ShieldCheck className="w-3 h-3 text-[#E5BB70]" /> : null}{p.role === "owner" ? t.owner : p.role === "admin" ? t.admin : t.member}</div></div>
            {mode === "members" ? <div className="flex gap-2 shrink-0">{canManage && p.role !== "owner" && p.id !== meId && <button onClick={() => setRole(p.id, p.role === "admin" ? "member" : "admin")} className="px-3 h-9 rounded-full bg-[#5C061F]/40 text-[#E5BB70] text-xs font-bold border border-[#E5BB70]/30">{p.role === "admin" ? t.removeAdmin : t.makeAdmin}</button>}{canManage && p.role !== "owner" && p.id !== meId && <button onClick={() => setConfirmRemove(p)} aria-label={t.delete} className="w-9 h-9 rounded-full bg-secondary text-red-400 grid place-items-center"><Trash2 className="w-4 h-4" /></button>}{p.id !== meId && <button onClick={() => reportUser(p)} aria-label={t.report} className="w-9 h-9 rounded-full bg-secondary text-[#E5BB70] grid place-items-center"><Flag className="w-4 h-4" /></button>}{p.id !== meId && <button onClick={() => setConfirmBlock(p)} aria-label={t.block} className="w-9 h-9 rounded-full bg-secondary text-red-400 grid place-items-center"><Ban className="w-4 h-4" /></button>}</div> : mode === "admins" && canManage && p.role !== "owner" && <div className="flex gap-2 shrink-0"><button onClick={() => setRole(p.id, p.role === "admin" ? "member" : "admin")} className="px-3 h-9 rounded-full bg-[#5C061F]/40 text-[#E5BB70] text-xs font-bold border border-[#E5BB70]/30">{p.role === "admin" ? t.removeAdmin : t.makeAdmin}</button><button onClick={() => setConfirmRemove(p)} aria-label={t.delete} className="w-9 h-9 rounded-full bg-secondary text-red-400 grid place-items-center"><Trash2 className="w-4 h-4" /></button></div>}
          </div>;
        })}

      </div>

      {confirmBlock && <div className="fixed inset-0 z-[140] bg-black/80 grid place-items-center px-8" onClick={() => setConfirmBlock(null)}><div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b className="text-lg">{t.block}</b><p className="mt-2 text-sm text-muted-foreground">{confirmBlock.name}</p><div className="mt-6 flex gap-3"><button onClick={() => setConfirmBlock(null)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button onClick={() => blockUser(confirmBlock)} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.block}</button></div></div></div>}

      {confirmRemove && <div className="fixed inset-0 z-[140] bg-black/80 grid place-items-center px-8" onClick={() => setConfirmRemove(null)}><div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b className="text-lg">{t.removeMember}</b><p className="mt-2 text-sm text-muted-foreground">{confirmRemove.name}</p><div className="mt-6 flex gap-3"><button onClick={() => setConfirmRemove(null)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button onClick={() => remove(confirmRemove.id)} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.delete}</button></div></div></div>}
    </div>
  );
}
