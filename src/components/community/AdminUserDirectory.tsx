import {useEffect,useRef,useState} from "react";
import {parsePhoneNumberFromString,type CountryCode,getCountries,getCountryCallingCode} from "libphonenumber-js/min";
import {supabase} from "@/integrations/supabase/client";

const db=supabase as unknown as {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
type Group={id:string;name:string};
type Row={id:string;name:string;avatar?:string|null;phone?:string|null;groups:Group[];can_invite:boolean};
const isGroup=(v:any):v is Group=>v&&uuid(v.id)&&typeof v.name==="string";
const isRow=(v:any):v is Row=>v&&uuid(v.id)&&typeof v.name==="string"&&Array.isArray(v.groups)&&v.groups.every(isGroup)&&typeof v.can_invite==="boolean";
function safeAvatar(value:unknown){
 try{
  if(typeof value!=="string")return null;
  const from=new URL(value),backend=new URL(import.meta.env.VITE_SUPABASE_URL);
  return from.protocol==="https:"&&from.origin===backend.origin&&from.pathname.startsWith("/storage/v1/object/public/")?from.href:null;
 }catch{return null;}
}
const ui="min-h-11 rounded-xl border border-white/15 bg-zinc-900 px-3 text-sm disabled:opacity-50";
export default function AdminUserDirectory({language,groups,onChanged}:{
 language:"en"|"es"|"pt";groups:Group[];onChanged:()=>void;
}){
 const L=(en:string,es:string,pt:string)=>language==="es"?es:language==="pt"?pt:en;
 const [group,setGroup]=useState("");
 const [input,setInput]=useState("");
 const [country,setCountry]=useState<CountryCode>("US");
 const [rows,setRows]=useState<Row[]>([]);
 const [selected,setSelected]=useState<Record<string,Row>>({});
 const [offset,setOffset]=useState(0);
 const [more,setMore]=useState(false);
 const [error,setError]=useState(false);
 const [busy,setBusy]=useState(false);
 const [action,setAction]=useState<"add"|"remove"|null>(null);
 const [changes,setChanges]=useState<{added:number;invited:number;removed:number;unavailable:number}|null>(null);
 const alive=useRef(false),working=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const targets=Object.values(selected);
 const normalized=()=>{
  const value=input.trim();
  if(!value||!/^[+\d() .-]+$/.test(value))return value;
  const phone=parsePhoneNumberFromString(value,country);
  return phone?.isValid()&&!phone.ext?phone.number:null;
 };
 const run=async(fn:()=>Promise<void>)=>{
  if(working.current)return;
  working.current=true;setBusy(true);setError(false);
  try{await fn();}catch{if(alive.current)setError(true);}
  finally{working.current=false;if(alive.current)setBusy(false);}
 };
 const load=async(page=0,scope=group,query=normalized())=>{
  if(query===null)throw Error("invalid input");
  const {data,error:rpcError}=await db.rpc("community_admin_directory",{p_group:scope||null,p_query:query,p_offset:page});
  const response=data as {rows?:unknown;has_more?:unknown}|null;
  if(rpcError||!response||!Array.isArray(response.rows)||!response.rows.every(isRow)||typeof response.has_more!=="boolean")throw Error("unavailable");
  if(alive.current){setRows(response.rows);setOffset(page);setMore(response.has_more);}
 };
 useEffect(()=>{void run(()=>load());},[]);
 const select=(row:Row)=>setSelected(items=>{
  if(items[row.id]){const next={...items};delete next[row.id];return next;}
  return Object.keys(items).length<10?{...items,[row.id]:row}:items;
 });
 const apply=()=>run(async()=>{
  if(!uuid(group)||!action||!targets.length)return;
  const requested=targets.map(r=>r.id);
  const {data,error:rpcError}=await db.rpc("community_admin_directory_apply",{p_group:group,p_users:requested,p_remove:action==="remove"});
  if(rpcError||!Array.isArray(data))throw Error("unavailable");
  const count={added:0,invited:0,removed:0,unavailable:0},received=new Set<string>();
  for(const entry of data){
   if(!entry||!requested.includes(entry.id)||received.has(entry.id))continue;
   received.add(entry.id);
   if(entry.status==="added"||entry.status==="invited"||entry.status==="removed")count[entry.status as "added"|"invited"|"removed"]++;
   else count.unavailable++;
  }
  count.unavailable+=requested.length-received.size;
  if(!alive.current)return;
  setChanges(count);setSelected({});setAction(null);onChanged();
  await load();
 });
 return <section aria-label={L("Registered users","Usuarios registrados","Usuários cadastrados")} className="space-y-3 py-4">
 <form onSubmit={e=>{e.preventDefault();void run(()=>load());}} className="flex flex-wrap items-end gap-2">
   <label className="flex min-w-52 flex-1 flex-col gap-1 text-sm">{L("Name or phone","Nombre o teléfono","Nome ou telefone")}
    <input value={input} onChange={e=>setInput(e.target.value)} disabled={busy} maxLength={100} className={ui} /></label>
   <select value={country} disabled={busy} onChange={e=>setCountry(e.target.value as CountryCode)} aria-label={L("Country calling code","Código telefónico del país","Código telefônico do país")} className={ui}>
    {getCountries().map(iso=><option key={iso} value={iso}>{iso} +{getCountryCallingCode(iso)}</option>)}
   </select>
   <button type="submit" disabled={busy} className={ui}>{L("Search","Buscar","Buscar")}</button>
 </form>
 <label className="flex flex-col gap-1 text-sm">{L("Group to manage","Grupo para administrar","Grupo para administrar")}
  <select className={ui} value={group} disabled={busy} onChange={e=>{
   const next=e.target.value;setGroup(next);setSelected({});setAction(null);setChanges(null);setRows([]);setMore(false);
   void run(()=>load(0,next));
  }}><option value="">{L("Choose a group","Selecciona un grupo","Selecione um grupo")}</option>
  {groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>
 </label>
 {rows.map(row=>{
  const avatar=safeAvatar(row.avatar);
  const member=row.groups.some(g=>g.id===group);
  return <div key={row.id} className="flex items-start gap-3 border-b border-white/10 py-2">
   <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-zinc-900 text-[#E5BB70]">{avatar?<img alt="" src={avatar} className="size-full object-cover"/>:row.name.slice(0,1).toUpperCase()}</span>
   <div className="min-w-0 flex-1"><p className="font-medium">{row.name}</p>
    {typeof row.phone==="string"&&/^\+[1-9][0-9]{7,14}$/.test(row.phone)&&<p className="text-sm">{row.phone}</p>}
    {row.groups.length>0&&<p className="text-xs text-zinc-400">{row.groups.map(g=>g.name).join(" · ")}</p>}
   </div>
   {group&&(row.can_invite||member)&&<label className="flex min-h-11 items-center gap-2 px-2 text-sm">
    <input aria-label={L("Select","Seleccionar","Selecionar")+" "+row.name} type="checkbox" disabled={busy||(!selected[row.id]&&targets.length>=10)} checked={!!selected[row.id]} onChange={()=>select(row)}/>
   </label>}
  </div>;
 })}
 {!rows.length&&!busy&&!error&&<p className="text-sm text-zinc-400">{L("No matching users.","No se encontraron usuarios.","Nenhum usuário encontrado.")}</p>}
 {(more||offset>0)&&<div className="flex gap-2">
   <button type="button" className={ui} disabled={busy||offset===0} onClick={()=>void run(()=>load(Math.max(0,offset-25)))}>{L("Previous","Anterior","Anterior")}</button>
   <button type="button" className={ui} disabled={busy||!more} onClick={()=>void run(()=>load(offset+25))}>{L("Next","Siguiente","Seguinte")}</button>
 </div>}
 {targets.length>0&&<div className="space-y-2">
  <p className="text-sm">{targets.map(row=>row.name).join(" · ")}</p>
  <div className="flex flex-wrap gap-2">
   <button type="button" className={ui} disabled={busy||targets.some(r=>!r.can_invite)} onClick={()=>setAction("add")}>{L("Add or invite","Agregar o invitar","Adicionar ou convidar")}</button>
   <button type="button" className={ui} disabled={busy||targets.some(r=>!r.groups.some(g=>g.id===group))} onClick={()=>setAction("remove")}>{L("Remove from group","Retirar del grupo","Remover do grupo")}</button>
   <button type="button" className={ui} disabled={busy} onClick={()=>{setSelected({});setAction(null);}}>{L("Clear selection","Borrar selección","Limpar seleção")}</button>
  </div>
 </div>}
 {action&&<div className="rounded-xl border border-[#E5BB70]/40 p-3">
  <p className="mb-2 text-sm">{action==="add"?L("Verified phones can be added directly. Other users must accept in the app.","Los teléfonos verificados permiten el alta directa. Los demás usuarios deben aceptar en la app.","Telefones verificados permitem adicionar imediatamente. Os demais usuários precisam aceitar no app."):L("Remove these members from the selected group?","¿Retirar a estas personas del grupo seleccionado?","Remover estas pessoas do grupo selecionado?")}</p>
  <button type="button" className={ui} disabled={busy} onClick={()=>void apply()}>{L("Confirm","Confirmar","Confirmar")}</button>{" "}
  <button type="button" className={ui} disabled={busy} onClick={()=>setAction(null)}>{L("Cancel","Cancelar","Cancelar")}</button>
 </div>}
 {changes&&<p role="status" className="text-sm">{L("Added","Agregados","Adicionados")}: {changes.added} · {L("Invited","Invitados","Convidados")}: {changes.invited} · {L("Removed","Retirados","Removidos")}: {changes.removed} · {L("Not changed","Sin cambios","Sem alterações")}: {changes.unavailable}</p>}
 {error&&<p role="status" className="text-sm text-red-300">{L("Could not complete the request.","No se pudo completar la solicitud.","Não foi possível concluir a solicitação.")}</p>}
 </section>;
}
