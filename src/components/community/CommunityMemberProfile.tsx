import { useEffect, useRef, useState } from "react";
import { Crown, ShieldCheck, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { dict, type Lang, type Words } from "./i18n";
import { GENERAL_PRAYER_ROOM_ID } from "./generalPrayerRoom";

export const COMMUNITY_PROFILE_FIELDS = "id,username,avatar_url";
export const COMMUNITY_MEMBER_FIELDS = "user_id,role";

export function CommunityMemberIdentity({name, avatar, role, t, expanded = false}: {
  name: string; avatar?: string | null; role?: string; t: Words; expanded?: boolean;
}) {
  const visibleName = name.trim() || t.member;
  const groupRole = role === "owner" || role === "admin" || role === "member" ? role : undefined;
  return <>
    <div className={`${expanded ? "size-14" : "size-10"} relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-secondary text-foreground`}>
      {name.trim() ? <span aria-hidden="true" className="font-bold">{visibleName[0].toUpperCase()}</span> : <User aria-hidden="true" size={20}/>}
      {avatar && <img key={avatar} src={avatar} referrerPolicy="no-referrer" alt="" className="absolute inset-0 size-full object-cover"
        onError={event => { event.currentTarget.hidden = true; }}/>}
    </div>
    <div className="min-w-0 flex-1">
      <div className={expanded ? "break-words font-semibold" : "truncate text-sm font-semibold"}>{visibleName}</div>
      {groupRole && <div className="flex items-center gap-1 text-xs text-muted-foreground">
        {groupRole === "owner" ? <Crown aria-hidden="true" size={13}/> : groupRole === "admin" ? <ShieldCheck aria-hidden="true" size={13}/> : null}
        {t[groupRole]}
      </div>}
    </div>
  </>;
}

export default function CommunityMemberProfile({groupId, id, profile, language, onClose}: {
  groupId: string; id: string;
  profile?: { username: string | null; avatar_url: string | null };
  language: string; onClose: () => void;
}) {
  const lang: Lang = language === "es" || language === "pt" ? language : "en";
  const t = dict[lang];
  const copy = {
    en: ["Community profile", "Back to prayer room"],
    es: ["Perfil de la comunidad", "Volver a la sala de oración"],
    pt: ["Perfil da Comunidade", "Voltar à sala de oração"],
  }[lang];
  const [membership, setMembership] = useState<{key: string; role: string}>();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (groupId === GENERAL_PRAYER_ROOM_ID) return;
    let active = true;
    void (async () => {
      try {
        const {data, error} = await supabase.from("community_group_members")
          .select(COMMUNITY_MEMBER_FIELDS).eq("group_id", groupId).eq("user_id", id).maybeSingle();
        if (active && !error && data?.user_id === id) setMembership({key: groupId + ":" + id, role: data.role});
      } catch { /* Do not infer a role from a failed or unauthorized lookup. */ }
    })();
    return () => { active = false; };
  }, [groupId, id]);
  const role = groupId !== GENERAL_PRAYER_ROOM_ID && membership?.key === groupId + ":" + id ? membership.role : undefined;
  return <section aria-label={copy[0]} className="rounded-lg bg-secondary p-3">
    <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{copy[0]}</h3>
    <div className="flex items-center gap-3 rounded-lg bg-card p-2 text-card-foreground">
      <CommunityMemberIdentity name={profile?.username ?? ""} avatar={profile?.avatar_url} role={role} t={t} expanded/>
    </div>
    <button ref={close} type="button" onClick={onClose}
      className="mt-1 min-h-11 w-full rounded-lg px-2 text-sm font-semibold hover:bg-card focus-visible:ring-2 focus-visible:ring-primary">
      {copy[1]}
    </button>
  </section>;
}
