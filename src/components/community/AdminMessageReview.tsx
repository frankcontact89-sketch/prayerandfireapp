import {useEffect,useRef,useState} from "react";
import {supabase} from "@/integrations/supabase/client";

const db=supabase as unknown as {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
type Entry={id:string;body:string|null;type:string|null;sender:string|null;at:string;group?:string|null;actor?:string|null;role?:string};
export default function AdminMessageReview({group,language,mode="review"}:{
 group:string|null;language:"en"|"es"|"pt";mode?:"review"|"audit";
}){
 const L=(en:string,es:string,pt:string)=>language==="es"?es:language==="pt"?pt:en;
 const [entries,setEntries]=useState<Entry[]>([]);
 const [remove,setRemove]=useState<Entry|null>(null);
 const [open,setOpen]=useState(false),[error,setError]=useState(false),[busy,setBusy]=useState(false);
 const inflight=useRef(false),live=useRef(false);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 const load=async()=>{
  const {data,error:rpcError}=await db.rpc(mode==="audit"?"community_admin_message_deletions":"community_admin_group_message_review",{p_group:group});
  if(rpcError||!Array.isArray(data))throw Error("unavailable");
  if(live.current)setEntries(data.filter(row=>row&&typeof row.id==="string"&&typeof row.at==="string").slice(0,50));
 };
 const perform=async(fn:()=>Promise<void>)=>{
  if(inflight.current)return;
  inflight.current=true;setBusy(true);setError(false);
  try{await fn();}catch{if(live.current)setError(true);}
  finally{inflight.current=false;if(live.current)setBusy(false);}
 };
 const date=(date:string)=>Number.isFinite(Date.parse(date))?new Date(date).toLocaleString(language):"";
 const media=(type:string|null)=>type==="audio"?L("Voice note","Nota de voz","Mensagem de voz"):type==="image"?L("Photo","Foto","Foto"):type==="document"?L("Document","Documento","Documento"):type?L("Attachment","Archivo","Arquivo"):"";
 const button="min-h-11 rounded-xl border border-white/15 bg-zinc-900 px-3 text-sm disabled:opacity-50";
 return <section className="my-4 space-y-2">
 <button type="button" className={button} aria-expanded={open} onClick={()=>{setOpen(!open);setRemove(null);if(!open)void perform(load);}}>
  {mode==="audit"?L("Deletion log","Registro de eliminaciones","Registro de exclusões"):L("Moderate messages","Moderar mensajes","Moderar mensagens")}
 </button>
 {open&&<>
  <button type="button" disabled={busy} className={button+" ml-2"} onClick={()=>void perform(load)}>{L("Refresh","Actualizar","Atualizar")}</button>
  {entries.map(row=><div key={row.id} className="rounded-xl border border-white/10 p-3">
   {mode==="audit"?<>
    <p>{row.actor||L("Authorized account","Cuenta autorizada","Conta autorizada")} · {row.group}</p>
    <p className="text-xs text-zinc-400">{date(row.at)} · {row.role==="admin"?L("Administrator","Administrador","Administrador"):L("Author","Autor","Autor")}</p>
   </>:<>
    <p className="text-xs text-zinc-400">{row.sender||L("Member","Miembro","Membro")} · {date(row.at)}</p>
    {row.body&&<p className="my-2 whitespace-pre-wrap break-words">{row.body}</p>}
    {row.type&&<p className="text-sm">{media(row.type)}</p>}
    <button type="button" disabled={busy} className={button+" mt-2 text-red-300"} onClick={()=>setRemove(row)}>{L("Delete message","Eliminar mensaje","Excluir mensagem")}</button>
   </>}
  </div>)}
  {remove&&<div role="group" aria-label={L("Confirm deletion","Confirmar eliminación","Confirmar exclusão")} className="rounded-xl border border-red-300/30 p-3">
   <p>{L("Remove this message from the conversation?","¿Eliminar este mensaje de la conversación?","Excluir esta mensagem da conversa?")}</p>
   <button type="button" className={button} disabled={busy} onClick={()=>void perform(async()=>{
    const result=await db.rpc("community_delete_group_message",{p_group:group,p_message:remove.id});
    if(result.error||(result.data as {status?:string}|null)?.status!=="deleted")throw Error("unavailable");
    if(live.current){setEntries(rows=>rows.filter(row=>row.id!==remove.id));setRemove(null);}
   })}>{L("Confirm","Confirmar","Confirmar")}</button>{" "}
   <button type="button" className={button} disabled={busy} onClick={()=>setRemove(null)}>{L("Cancel","Cancelar","Cancelar")}</button>
  </div>}
  {error&&<p role="status" className="text-sm text-red-300">{L("Could not complete the request.","No se pudo completar la solicitud.","Não foi possível concluir a solicitação.")}</p>}
 </>}
 </section>;
}
