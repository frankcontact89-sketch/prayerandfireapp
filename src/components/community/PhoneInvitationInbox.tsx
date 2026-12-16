import {useEffect,useRef,useState} from "react";
import {supabase} from "@/integrations/supabase/client";

const db=supabase as unknown as {rpc(name:string,args?:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
type Pending={ticket:string;inviter:string};
const valid=(row:unknown):row is Pending=>{
 if(!row||typeof row!=="object")return false;
 const {ticket,inviter}=row as Partial<Pending>;
 return typeof ticket==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ticket)&&typeof inviter==="string";
};

export default function PhoneInvitationInbox({language,version,onJoined}:{
 language:"en"|"es"|"pt"; version:number; onJoined:()=>Promise<unknown>;
}){
 const life=useRef(false);
 const generation=useRef(0);
 const active=useRef(new Set<string>());
 const [pending,setPending]=useState<Pending[]>([]);
 const [busy,setBusy]=useState<string[]>([]);
 const [failed,setFailed]=useState(false);
 const [reload,setReload]=useState(0);
 const L=(en:string,es:string,pt:string)=>language==="es"?es:language==="pt"?pt:en;
 useEffect(()=>{life.current=true;return()=>{life.current=false;};},[]);
 useEffect(()=>{
  let stopped=false;
  const fetch=async()=>{
   if(document.visibilityState==="hidden")return;
   const scope=++generation.current;
   try{
    const {data,error}=await db.rpc("community_member_phone_invitations");
    if(!error&&!stopped&&scope===generation.current&&Array.isArray(data))setPending(data.filter(valid));
   }catch{/* The existing group list is usable even if the invitation service is unavailable. */}
  };
  void fetch();
  document.addEventListener("visibilitychange",fetch);
  return()=>{stopped=true;document.removeEventListener("visibilitychange",fetch);};
 },[version,reload]);
 async function respond(ticket:string,accept:boolean){
  if(active.current.has(ticket))return;
  active.current.add(ticket);
  setBusy([...active.current]);setFailed(false);
  try{
   const {data,error}=await db.rpc("community_member_phone_respond",{p_ticket:ticket,p_accept:accept});
   if(!life.current)return;
   const status=(data as {status?:string}|null)?.status;
   if(error||!["joined","declined","unavailable"].includes(status??""))throw Error("request failed");
   generation.current++;
   setPending(rows=>rows.filter(row=>row.ticket!==ticket));
   if(status==="joined")await onJoined();
   if(status==="unavailable")setFailed(true);
   setReload(n=>n+1);
  }catch{if(life.current)setFailed(true);}
  finally{active.current.delete(ticket);if(life.current)setBusy([...active.current]);}
 }
 if(!pending.length&&!failed)return null;
 return <section aria-label={L("Group invitations","Invitaciones a grupos","Convites para grupos")} className="my-2 space-y-2">
 {pending.map(row=><div key={row.ticket} className="rounded-2xl border border-border bg-card p-3">
  <p className="font-semibold">{L("Invitation to a private group","Invitación a un grupo privado","Convite para um grupo privado")}</p>
  {row.inviter&&<p className="truncate text-sm text-muted-foreground">{L("Invited by","Invita","Convite de")}: {row.inviter}</p>}
  <div className="mt-2 flex flex-wrap gap-2">
   <button type="button" disabled={busy.includes(row.ticket)} onClick={()=>void respond(row.ticket,true)} className="min-h-11 rounded-xl bg-[var(--pf-burgundy)] px-4 font-semibold text-[var(--pf-gold)] disabled:opacity-50">{L("Accept invitation","Aceptar invitación","Aceitar convite")}</button>
   <button type="button" disabled={busy.includes(row.ticket)} onClick={()=>void respond(row.ticket,false)} className="min-h-11 rounded-xl bg-secondary px-4 disabled:opacity-50">{L("Decline","Rechazar","Recusar")}</button>
  </div>
 </div>)}
 {failed&&<p role="alert" className="text-sm text-muted-foreground">{L("Could not complete this invitation.","No se pudo completar esta invitación.","Não foi possível concluir este convite.")}</p>}
 </section>;
}
