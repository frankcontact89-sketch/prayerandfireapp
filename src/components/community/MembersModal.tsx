import { normalizeCommunitySearch } from "./communitySearch";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, MoreHorizontal, Search, X } from "lucide-react";
import PhoneMemberAdd from "./PhoneMemberAdd";
import { supabase } from "@/integrations/supabase/client";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Words } from "./i18n";
import { CommunityMemberIdentity, COMMUNITY_MEMBER_FIELDS, COMMUNITY_PROFILE_FIELDS } from "./CommunityMemberProfile";

const db: any = supabase;

type P = { id: string; name: string; avatar?: string | null; role?: string };
type Props = { t: Words; language:"en"|"es"|"pt"; groupId: string; mode: "add" | "admins" | "members"; canManage: boolean; onClose: () => void; onChanged: () => void };

export default function MembersModal(props: Props) {
  const {mode,groupId,canManage,language,onClose,onChanged}=props;
  return mode==="add"
    ? <PhoneMemberAdd key={groupId} group={groupId} allowed={canManage} language={language} onClose={onClose} onChanged={onChanged}/>
    : <Roster {...props} mode={mode}/>;
}
function Roster({t,language,groupId,mode,canManage,onClose,onChanged}:Omit<Props,"mode">&{mode:"admins"|"members"}) {
  const actionFailed = language === "es" ? "No se pudo completar la acción." : language === "pt" ? "Não foi possível concluir a ação." : "Could not complete the action.";
  const [list, setList] = useState<P[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const memberActions = language === "es" ? "Acciones del miembro" : language === "pt" ? "Ações do membro" : "Member actions";
  const [confirmRole, setConfirmRole] = useState<P | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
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
    setLoadFailed(false);
    const { data: mems, error: memberError } = await db.from("community_group_members").select(COMMUNITY_MEMBER_FIELDS).eq("group_id", groupId);
    if (memberError) { setList([]); setLoadFailed(true); setLoading(false); return; }
    const memberIds = (mems || []).map((m: any) => m.user_id);

      const { data: profs, error: profileError } = memberIds.length ? await db.from("profiles").select(COMMUNITY_PROFILE_FIELDS).in("id", memberIds) : { data: [], error: null };
      if (profileError) { setList([]); setLoadFailed(true); setLoading(false); return; }
      const pm = new Map((profs || []).map((p: any) => [p.id, p]));
      setList(
        (mems || []).map((m: any) => {
          const p: any = pm.get(m.user_id) || {};
          return { id: m.user_id, name: p.username || "", avatar: p.avatar_url, role: m.role };
        })
      );
      setLoading(false);
  }, [groupId, mode]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const s = normalizeCommunitySearch(q);
    if (!s) return list;
    return list.filter((p) => normalizeCommunitySearch(p.name || t.member).includes(s));
  }, [list, q, t.member]);

  const blockUser = async (p: P) => {
    setConfirmBlock(null);
    if (!meId) return;
    const { error } = await db.from("community_blocks").insert({ blocker_id: meId, blocked_id: p.id });
    if (error) { setMsg({ kind: "err", text: error.code === "42501" ? t.noPermission : actionFailed }); return; }
    setMsg({ kind: "ok", text: t.blockedDone });
  };

  const reportUser = async (p: P) => {
    if (!meId) return;
    const { error } = await db.from("community_reports").insert({ reporter_id: meId, reported_user_id: p.id, group_id: groupId, reason: "member_report", status: "pending" });
    if (error) { setMsg({ kind: "err", text: error.code === "42501" ? t.noPermission : actionFailed }); return; }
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
    <div className="fixed inset-0 z-[120] pf-flame-surface bg-background text-foreground flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <header className="shrink-0 h-14 px-3 flex items-center gap-3 border-b border-border bg-background">
        <button onClick={onClose} aria-label={t.back} className="w-10 h-10 rounded-full bg-secondary grid place-items-center"><ArrowLeft className="w-5 h-5" /></button>
        <b className="flex-1 min-w-0 leading-tight">{mode === "members" ? t.currentMembers : (language === "es" ? "Miembros y administradores del grupo" : language === "pt" ? "Membros e administradores do grupo" : "Members and group admins")}</b>
      </header>

      <div className="shrink-0 px-4 pt-3 pb-2 bg-background">
        <div className="relative"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.searchPeople} className="w-full h-11 rounded-xl bg-secondary border border-border pl-9 pr-3 outline-none text-sm" /></div>
        {msg && <div className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${msg.kind === "ok" ? "bg-[#5C061F]/30 text-[#E5BB70]" : "bg-red-500/10 text-red-300"}`}><span className="flex-1">{msg.text}</span><button onClick={() => setMsg(null)} aria-label={t.cancel}><X className="w-3.5 h-3.5" /></button></div>}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4" style={{ paddingBottom: "calc(24px + env(safe-area-inset-bottom))" }}>
        {loading && <div className="py-8 text-center text-muted-foreground text-sm">…</div>}
        {!loading && loadFailed && <div role="alert" className="py-8 space-y-3 text-center text-sm"><p>{actionFailed}</p><button type="button" onClick={load} className="h-11 rounded-xl border border-border px-4">{language === "es" ? "Reintentar" : language === "pt" ? "Tentar novamente" : "Try again"}</button></div>}
        {!loading && !loadFailed && !filtered.length && <div className="py-8 text-center text-muted-foreground text-sm">{t.noResults}</div>}
        {filtered.map((p) => {
          return <div key={p.id} className="flex items-center gap-3 py-2.5 border-b border-white/5">
            <CommunityMemberIdentity name={p.name} avatar={p.avatar} role={p.role} t={t}/>
            {(canManage && p.role !== "owner" && (mode === "admins" || p.id !== meId) || mode === "members" && p.id !== meId) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><button type="button" aria-label={memberActions} className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-secondary text-foreground"><MoreHorizontal className="size-5" /></button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="z-[145]">
                  {canManage && p.role !== "owner" && (mode === "admins" || p.id !== meId) && <>
                    <DropdownMenuItem onSelect={() => setConfirmRole(p)} className="min-h-11">{p.role === "admin" ? t.removeAdmin : t.makeAdmin}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setConfirmRemove(p)} className="min-h-11 text-destructive">{t.removeMember}</DropdownMenuItem>
                  </>}
                  {mode === "members" && p.id !== meId && <>
                    <DropdownMenuItem onSelect={() => reportUser(p)} className="min-h-11">{t.report}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setConfirmBlock(p)} className="min-h-11 text-destructive">{t.block}</DropdownMenuItem>
                  </>}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>;
        })}

      </div>

      {confirmBlock && <div className="fixed inset-0 z-[140] bg-black/80 grid place-items-center px-8" onClick={() => setConfirmBlock(null)}><div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b className="text-lg">{t.block}</b><p className="mt-2 text-sm text-muted-foreground">{confirmBlock.name}</p><div className="mt-6 flex gap-3"><button onClick={() => setConfirmBlock(null)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button onClick={() => blockUser(confirmBlock)} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.block}</button></div></div></div>}

      {confirmRole && <div className="fixed inset-0 z-[140] bg-black/80 grid place-items-center px-8" onClick={() => setConfirmRole(null)}><div role="alertdialog" aria-modal="true" aria-labelledby="confirm-member-role" onClick={e => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b id="confirm-member-role" className="text-lg">{confirmRole.role === "admin" ? t.removeAdmin : t.makeAdmin}</b><p className="mt-2 text-sm text-muted-foreground">{confirmRole.name || t.member}</p><div className="mt-6 flex gap-3"><button type="button" onClick={() => setConfirmRole(null)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button type="button" onClick={() => { const member = confirmRole; setConfirmRole(null); void setRole(member.id, member.role === "admin" ? "member" : "admin"); }} className="flex-1 h-12 rounded-2xl bg-[#681B3D] text-white font-bold">{language === "es" ? "Confirmar" : language === "pt" ? "Confirmar" : "Confirm"}</button></div></div></div>}
      {confirmRemove && <div className="fixed inset-0 z-[140] bg-black/80 grid place-items-center px-8" onClick={() => setConfirmRemove(null)}><div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b className="text-lg">{t.removeMember}</b><p className="mt-2 text-sm text-muted-foreground">{confirmRemove.name}</p><div className="mt-6 flex gap-3"><button onClick={() => setConfirmRemove(null)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button onClick={() => remove(confirmRemove.id)} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.delete}</button></div></div></div>}
    </div>
  );
}
