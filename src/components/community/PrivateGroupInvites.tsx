import {useEffect,useRef,useState} from "react";
import {Share} from "@capacitor/share";
import {supabase} from "@/integrations/supabase/client";
import {useAppLanguage} from "@/lib/app-language";
import {resolvePrivateInviteReceiver} from "./privateInviteOrigin";

export function isMissingMembershipRpc(error:unknown):boolean {
 if(typeof error!=="object"||error===null||!("code" in error))return false;
 return error.code==="PGRST202"||error.code==="42883";
}

const db=supabase as unknown as {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
const key="pf.private-group-invitation";
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const row=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const MSG = (lang:string,en:string,es:string,pt:string)=>lang==="es"?es:lang==="pt"?pt:en;
function trustedPhoto(value:unknown):string|null{
 if(typeof value!=="string")return null;
 try{
  const url=new URL(value), backend=new URL(import.meta.env.VITE_SUPABASE_URL);
  return url.protocol==="https:"&&url.origin===backend.origin&&url.pathname.startsWith("/storage/v1/object/public/")?url.href:null;
 }catch{return null;}
}
const button="min-h-11 rounded-xl border border-border bg-secondary px-3 text-sm font-medium disabled:opacity-50";

export function PrivateGroupInviteAdmin({group,language,onChanged}:{
 group:string;language:"en"|"es"|"pt";onChanged:()=>void;
}){
 const L=(en:string,es:string,pt:string)=>MSG(language,en,es,pt);
 const [open,setOpen]=useState(false);
 const [requests,setRequests]=useState<Record<string,unknown>[]>([]);
 const [prepared,setPrepared]=useState<string>();
 const [preparing,setPreparing]=useState(false);
 const working=useRef(false);
 const [message,setMessage]=useState<"error"|"not-configured"|"approved"|"revoked"|"copied"|null>(null);
 const active=useRef(false);
 const inviteReceiver=import.meta.env.VITE_PF_ISOLATED_STAGE==="1"?new URL("/",window.location.origin).href:
  resolvePrivateInviteReceiver(import.meta.env.VITE_PF_PRIVATE_INVITE_VERIFIED_RECEIVER);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 const refresh=async()=>{
  const resp=await db.rpc("community_private_invite_inbox",{p_group:group});
  if(resp.error||!Array.isArray(resp.data))throw Error("unavailable");
  if(active.current)setRequests(resp.data.map(row).filter(r=>validId(r.id)&&["pending","claimed"].includes(String(r.status))));
 };
 useEffect(()=>{
  if(!open)return;
  let stopped=false, pending=false;
  const sync=async()=>{
   if(stopped||pending||working.current||document.visibilityState!=="visible")return;
   pending=true;
   try{
    const resp=await db.rpc("community_private_invite_inbox",{p_group:group});
    if(!stopped&&!working.current&&!resp.error&&Array.isArray(resp.data)){
     setRequests(resp.data.map(row).filter(r=>validId(r.id)&&["pending","claimed"].includes(String(r.status))));
    }
   }catch{/* preserve the last confirmed state on an automatic refresh failure */}
   finally{pending=false;}
  };
  const timer=window.setInterval(()=>void sync(),15000);
  document.addEventListener("visibilitychange",sync);
  return()=>{stopped=true;window.clearInterval(timer);document.removeEventListener("visibilitychange",sync);};
 },[open,group]);
 const task=async(fn:()=>Promise<void>)=>{
  if(working.current)return;
  working.current=true;setPreparing(true);setMessage(null);
  try{await fn();}catch{if(active.current)setMessage("error");}
  finally{working.current=false;if(active.current)setPreparing(false);}
 };
 const issue=()=>task(async()=>{
  if(!inviteReceiver){if(active.current)setMessage("not-configured");return;}
  const resp=await db.rpc("community_private_invite_issue",{p_group:group});
  const result=row(resp.data);
  if(isMissingMembershipRpc(resp.error)){if(active.current)setMessage("not-configured");return;}
  if(resp.error||!validId(result.token))throw Error("unavailable");
  const url=new URL(inviteReceiver);url.hash="group-invite="+result.token;
  if(active.current)setPrepared(url.href);
  await refresh();
 });
 const share=async()=>{
  if(!prepared)return;
  try{await Share.share({title:"Prayer & Fire",url:prepared});}
  catch(e){
   if(/cancel|abort/i.test(String(e)))return;
   try{await navigator.clipboard.writeText(prepared);setMessage("copied");}catch{setMessage("error");}
  }
 };
 const review=(id:unknown,approve:boolean)=>task(async()=>{
  if(!validId(id))return;
  const resp=await db.rpc("community_private_invite_review",{p_group:group,p_id:id,p_approve:approve});
  const status=row(resp.data).status;
  if(resp.error||status!==(approve?"approved":"revoked"))throw Error("unavailable");
  await refresh();
  if(active.current){setMessage(approve?"approved":"revoked");if(!approve)setPrepared(undefined);}
  if(approve)onChanged();
 });
 return <section className="mt-6 border-t border-border pt-3">
 <button type="button" aria-expanded={open} className={button} onClick={()=>{
  setOpen(!open);if(!open)void task(refresh);
 }}>{L("Private invitation links","Enlaces privados de invitación","Links privados de convite")}</button>
 {open&&<div className="mt-3 space-y-3">
 {inviteReceiver?<button type="button" className={button} onClick={()=>void issue()} disabled={preparing}>{L("Create single-use link","Crear enlace de un solo uso","Criar link de uso único")}</button>:<p className="text-sm text-muted-foreground">{L("Private links aren’t available right now.","Los enlaces privados no están disponibles en este momento.","Os links privados não estão disponíveis no momento.")}</p>}
 {prepared&&<button type="button" className={button} onClick={()=>void share()}>{L("Share private link","Compartir enlace privado","Compartilhar link privado")}</button>}
 {requests.map(r=><div key={String(r.id)} className="rounded-xl border border-border bg-card p-3">
  {trustedPhoto(r.claimant_avatar)&&<img alt="" src={trustedPhoto(r.claimant_avatar)!} className="mb-2 h-10 w-10 rounded-full object-cover"/>}
  <p className="font-medium">{r.status==="claimed"?(typeof r.claimant_name==="string"&&r.claimant_name.trim()||L("Account requesting access","Cuenta que solicita acceso","Conta solicitando acesso")):L("Waiting for the recipient","Esperando al destinatario","Aguardando o destinatário")}</p>
  {r.status==="claimed"&&<p className="text-xs text-muted-foreground">{L("Confirm this is the person you invited before approving.","Confirma que sea la persona a la que invitaste antes de aprobar.","Confirme que é a pessoa convidada antes de aprovar.")}</p>}
  {typeof r.claimant_id==="string"&&r.status==="claimed"&&<p className="break-all text-xs text-muted-foreground">{L("Account ID","ID de cuenta","ID da conta")}: {r.claimant_id}</p>}
  {typeof r.expires_at==="string"&&Number.isFinite(Date.parse(r.expires_at))&&<p className="text-xs text-muted-foreground">{L("Expires","Vence","Expira")}: {new Date(r.expires_at).toLocaleString(language)}</p>}
  <div className="mt-2 flex flex-wrap gap-2">
  {r.status==="claimed"&&<button type="button" className={button} disabled={preparing} onClick={()=>void review(r.id,true)}>{L("Approve this account","Aprobar esta cuenta","Aprovar esta conta")}</button>}
  <button type="button" className={button} disabled={preparing} onClick={()=>void review(r.id,false)}>{L("Cancel link","Cancelar enlace","Cancelar link")}</button>
  </div>
 </div>)}
 <button type="button" className={button} onClick={()=>void task(refresh)} disabled={preparing}>{L("Refresh requests","Actualizar solicitudes","Atualizar solicitações")}</button>
 {message&&<p role={message==="error"||message==="not-configured"?"alert":"status"} className="text-sm">{message==="not-configured"?L("Private invitation links are not available right now.","Los enlaces privados de invitación no están disponibles en este momento.","Os links privados de convite não estão disponíveis no momento."):message==="error"?L("Could not complete the request.","No se pudo completar la solicitud.","Não foi possível concluir a solicitação."):message==="approved"?L("Account approved.","Cuenta aprobada.","Conta aprovada."):message==="revoked"?L("Link cancelled.","Enlace cancelado.","Link cancelado."):L("Link copied.","Enlace copiado.","Link copiado.")}</p>}
 </div>}
 </section>;
}

function takeShareToken(){
 try{
  const match=window.location.hash.match(/^#group-invite=([0-9a-f-]+)$/i);
  if(match){
   window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);
   if(validId(match[1])){
    try{sessionStorage.setItem(key,match[1]);}catch{/* Use memory if disabled. */}
    return match[1];
   }
  }
  const resumed=sessionStorage.getItem(key);
  return validId(resumed)?resumed:null;
 }catch{return null;}
}
export function PrivateGroupInviteClaim(){
 const {language}=useAppLanguage();
 const L=(en:string,es:string,pt:string)=>MSG(language,en,es,pt);
 const [token,setToken]=useState(takeShareToken);
 const [uid,setUid]=useState<string|null>(null);
 const [answer,setAnswer]=useState<"claimed"|"unavailable"|"retry"|null>(null);
 const [busy,setBusy]=useState(false);
 const active=useRef<string|null>(null),run=useRef(false),generation=useRef(0);
 useEffect(()=>{
  const {data}=supabase.auth.onAuthStateChange((_e,session)=>{
   const next=session?.user?.id??null;
   if(active.current!==next){generation.current++;active.current=next;setUid(next);setAnswer(null);}
  });
  const capture=()=>{if(window.location.hash.startsWith("#group-invite=")){generation.current++;setToken(takeShareToken());setAnswer(null);}};
  window.addEventListener("hashchange",capture);
  return()=>{data.subscription.unsubscribe();window.removeEventListener("hashchange",capture);};
 },[]);
 const dismiss=()=>{
  try{sessionStorage.removeItem(key);}catch{/* Not stored. */}
  setToken(null);setAnswer(null);
 };
 if(!uid||(!token&&!answer))return null;
 const submit=async()=>{
  if(!token||run.current)return;
  const actor=uid, scope=generation.current;
  run.current=true;setBusy(true);
  try{
   const resp=await db.rpc("community_private_invite_claim",{p_token:token});
   if(active.current!==actor||scope!==generation.current)return;
   const status=row(resp.data).status;
   if(resp.error)throw Error("unavailable");
   dismiss();setAnswer(status==="claimed"||status==="already_claimed"?"claimed":"unavailable");
  }catch{if(active.current===actor&&scope===generation.current)setAnswer("retry");}
  finally{run.current=false;setBusy(false);}
 };
 return <aside className="fixed bottom-[calc(env(safe-area-inset-bottom)+5rem)] left-1/2 z-[150] w-[min(92vw,28rem)] -translate-x-1/2 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-lg" aria-label={L("Private group invitation","Invitación a un grupo privado","Convite para um grupo privado")}>
  {answer==="claimed"?<p role="status">{L("Request sent. A group administrator must approve this account.","Solicitud enviada. Un administrador del grupo debe aprobar esta cuenta.","Solicitação enviada. Um administrador do grupo precisa aprovar esta conta.")}</p>:answer==="unavailable"?<p role="status">{L("This link is no longer available.","Este enlace ya no está disponible.","Este link não está mais disponível.")}</p>:<>
   <p className="font-semibold">{L("Private group invitation","Invitación a un grupo privado","Convite para um grupo privado")}</p>
   <p className="mb-2 text-sm">{L("A group administrator must approve this account.","Un administrador del grupo debe aprobar esta cuenta.","Um administrador do grupo precisa aprovar esta conta.")}</p>
   {answer==="retry"&&<p role="alert">{L("Try again.","Inténtalo de nuevo.","Tente novamente.")}</p>}
   <button type="button" className={button} onClick={()=>void submit()} disabled={busy}>{L("Request to join","Solicitar ingreso","Solicitar entrada")}</button>
  </>}
  <button type="button" className={button+" ml-2"} onClick={dismiss} disabled={busy}>{L("Close","Cerrar","Fechar")}</button>
 </aside>;
}
