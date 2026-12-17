import {isMissingMembershipRpc, PrivateGroupInviteAdmin} from "./PrivateGroupInvites";
import {useMemo,useRef,useState} from "react";
import {ArrowLeft, Phone, Share2, User} from "lucide-react";
import {Share} from "@capacitor/share";
import {getCountries,getCountryCallingCode,parsePhoneNumberFromString,type CountryCode} from "libphonenumber-js/min";
import {supabase} from "@/integrations/supabase/client";

const db=supabase as unknown as {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
const validId=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const flag=(iso:string)=>Array.from(iso,ch=>String.fromCodePoint(127397+ch.charCodeAt(0))).join("");
type Found={confirmation:string;name:string;avatar:string|null};
type Stage="idle"|"busy"|"found"|"unavailable"|"limited"|"already"|"error"|"not-configured"|"invited";
function safeAvatar(value:unknown):string|null {
 if(typeof value!=="string")return null;
 try{
  const address=new URL(value,window.location.href);
  const backend=new URL(import.meta.env.VITE_SUPABASE_URL);
  return ((address.protocol==="https:"&&address.origin===backend.origin&&address.pathname.startsWith("/storage/v1/object/public/"))||
   (address.origin===window.location.origin&&/^\/[^/]+\.(png|jpe?g|webp)$/i.test(address.pathname)))?address.href:null;
 }catch{return null;}
}

export default function PhoneMemberAdd({group,allowed,language,onClose,onChanged}:{
 group:string;allowed:boolean;language:"en"|"es"|"pt";onClose:()=>void;onChanged:()=>void;
}) {
 const L=(en:string,es:string,pt:string)=>language==="es"?es:language==="pt"?pt:en;
 const [country,setCountry]=useState<CountryCode>("US");
 const [input,setInput]=useState("");
 const [stage,setStage]=useState<Stage>("idle");
 const [found,setFound]=useState<Found|null>(null);
 const [copied,setCopied]=useState(false);
 const command=useRef(false);
 const countries=useMemo(()=>{
  const display=new Intl.DisplayNames([language],{type:"region"});
  return getCountries().map(iso=>({iso,name:display.of(iso)??iso,code:getCountryCallingCode(iso)}))
    .sort((a,b)=>a.name.localeCompare(b.name,language));
 },[language]);
 const parse=()=> {
  const value=input.trim();
  if(!/^[+\d().\s-]{6,35}$/.test(value))return null;
  const parsed=parsePhoneNumberFromString(value,country);
  return parsed?.isValid()&&!parsed.ext?parsed.number:null;
 };
 const reset=()=>{setStage("idle");setFound(null);setCopied(false);};
 const resolveReply=(data:unknown)=>{
  if(!data||typeof data!=="object"||Array.isArray(data)){setStage("error");return;}
  const row=data as Record<string,unknown>;
  if(row.status==="found"&&validId(row.confirmation)&&typeof row.name==="string"&&row.name.trim()&&typeof row.verified==="boolean"){
   setFound({confirmation:row.confirmation,name:row.name,avatar:safeAvatar(row.avatar)});setStage("found");return;
  }
  setFound(null);
  if(row.status==="invited"){setInput("");setStage("invited");return;}
  if(row.status==="already_member"){setStage("already");return;}
  if(row.status==="limited"){setStage("limited");return;}
  setStage(row.status==="unavailable"?"unavailable":"error");
 };
 const run=async(confirm:boolean)=>{
  if(!allowed||command.current)return;
  const phone=confirm?null:parse();
  if(confirm&&!found)return;
  if(!confirm&&!phone){setStage("error");return;}
  command.current=true;setStage("busy");setCopied(false);
  try{
   const reply=await (confirm
    ? db.rpc("community_member_phone_confirm",{p_group:group,p_confirmation:found!.confirmation})
    : db.rpc("community_member_phone_lookup",{p_group:group,p_phone:phone}));
   if(isMissingMembershipRpc(reply.error)){setStage("not-configured");setFound(null);return;}
   if(reply.error)throw Error("not available");
   resolveReply(reply.data);
  }catch{setStage("error");setFound(null);}
  finally{command.current=false;}
 };
 const share=async()=>{
  const url=import.meta.env.VITE_PF_ISOLATED_STAGE==="1"
   ? new URL("/",import.meta.env.VITE_SUPABASE_URL).href : "https://prayerandfire.org/";
  const text=L("Create your Prayer & Fire account, then let me know so I can add you.",
   "Crea tu cuenta de Prayer & Fire y avísame para agregarte.",
   "Crie sua conta do Prayer & Fire e me avise para adicionar você.");
  try{await Share.share({title:"Prayer & Fire",text,url});}
  catch(error){
   if(/cancel|abort/i.test(error instanceof Error?error.message:String(error)))return;
   try{await navigator.clipboard.writeText(`${text}\n${url}`);setCopied(true);}catch{setStage("error");}
  }
 };
 const message=stage==="already"?L("Already a member.","Ya pertenece al grupo.","Já faz parte do grupo."):
  stage==="limited"?L("Too many lookups. Try again later.","Demasiadas búsquedas. Inténtalo más tarde.","Muitas buscas. Tente mais tarde."):
  stage==="invited"?L("Invitation sent in Prayer & Fire.","Invitación enviada dentro de Prayer & Fire.","Convite enviado pelo Prayer & Fire."):
  stage==="not-configured"?L("Adding members by phone is not available right now.","La incorporación por teléfono no está disponible en este momento.","A inclusão por telefone não está disponível no momento."):
  stage==="error"?L("Couldn’t complete this request. Check the phone number and try again.","No se pudo completar. Verifica el número e inténtalo de nuevo.","Não foi possível concluir. Confira o número e tente de novo."):"";
 return <div className="fixed inset-0 z-[120] flex flex-col pf-flame-surface bg-background text-foreground" style={{paddingTop:"env(safe-area-inset-top)"}}>
  <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-3">
   <button onClick={onClose} disabled={stage==="busy"} aria-label={L("Back","Atrás","Voltar")} className="grid size-11 place-items-center rounded-full bg-secondary"><ArrowLeft size={18}/></button>
   <h2 className="font-semibold">{L("Add members","Agregar miembros","Adicionar membros")}</h2>
  </header>
  {!allowed?<p role="alert" className="p-4">{L("You don’t have permission.","No tienes permiso.","Você não tem permissão.")}</p>:
  <form className="mx-auto w-full max-w-xl flex-1 overflow-auto px-4 py-4" onSubmit={ev=>{ev.preventDefault();void run(stage==="found");}}>
   <label htmlFor="pf-member-phone" className="block pb-2 text-sm font-semibold">{L("Registered phone number","Número telefónico registrado","Número de telefone cadastrado")}</label>
   <div className="flex gap-2">
    <div className="relative flex h-11 w-24 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-sm font-medium">
     <span aria-hidden="true">{flag(country)} +{getCountryCallingCode(country)}</span>
     <select aria-label={L("Country and calling code","País y código telefónico","País e código telefônico")} value={country}
      disabled={stage==="busy"} onChange={ev=>{setCountry(ev.target.value as CountryCode);reset();}}
      className="absolute inset-0 h-full w-full opacity-0 focus-visible:opacity-100">
      {countries.map(c=><option key={c.iso} value={c.iso}>{flag(c.iso)} +{c.code} {c.name}</option>)}
     </select>
    </div>
    <input id="pf-member-phone" type="tel" inputMode="tel" autoComplete="off" maxLength={35} value={input} disabled={stage==="busy"}
     onChange={ev=>{setInput(ev.target.value);reset();}} className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-secondary px-3" />
   </div>
   {found&&<div className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
    <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary text-[var(--pf-gold)]">
    {found.avatar?<img src={found.avatar} alt="" className="size-full object-cover"/>:<User size={20}/>}</span>
    <div className="min-w-0"><b className="block truncate">{found.name}</b>
    <p className="text-sm text-muted-foreground">{L("They’ll need to accept in the app.","La persona debe aceptar en la app.","A pessoa precisa aceitar pelo app.")}</p></div>
   </div>}
   {stage==="unavailable"&&<section className="mt-4 space-y-2 rounded-2xl border border-border bg-card p-3">
    <p>{L("No account is available for this number.","No hay una cuenta disponible para este número.","Nenhuma conta está disponível para este número.")}</p>
    <p className="text-xs text-muted-foreground">{L("The signup link does not grant group access.","El enlace de registro no da acceso al grupo.","O link de cadastro não dá acesso ao grupo.")}</p>
    <button type="button" className="flex min-h-11 items-center gap-2 rounded-xl bg-secondary px-3" onClick={()=>void share()}>
     <Share2 size={17}/>{L("Share signup link","Compartir enlace de registro","Compartilhar link de cadastro")}</button>
    {copied&&<p role="status">{L("Link copied.","Enlace copiado.","Link copiado.")}</p>}
   </section>}
   {message&&<p role={stage==="error"||stage==="not-configured"?"alert":"status"} className="mt-3 text-sm">{message}</p>}
   {stage!=="unavailable"&&stage!=="invited"&&stage!=="already"&&
    <button type="submit" disabled={stage==="busy"||!input.trim()}
     className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--pf-burgundy)] px-3 font-semibold text-[var(--pf-gold)] disabled:opacity-50">
     <Phone size={17}/>{stage==="busy"?L("Checking…","Verificando…","Verificando…"):stage==="found"
      ?L("Send invitation","Enviar invitación","Enviar convite"):L("Find by phone","Buscar por teléfono","Buscar por telefone")}</button>}
   <PrivateGroupInviteAdmin key={group} group={group} language={language} onChanged={onChanged}/>
  </form>}
 </div>;
}
