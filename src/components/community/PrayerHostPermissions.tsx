import {useEffect,useState} from "react";
import {changePrayerGrant,prayerGrantedHosts} from "./prayerRoomLifecycle";

export default function PrayerHostPermissions({room,admins,L}:{
 room:string;admins:{id:string;name:string}[];L:(en:string,es:string,pt:string)=>string;
}) {
 const [grants,setGrants]=useState<string[]|null>(null);
 const [busy,setBusy]=useState<string|null>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  let live=true;
  void prayerGrantedHosts(room).then(values=>{
   if(live){setGrants(values);setFailed(!values);}
  }).catch(()=>{if(live)setFailed(true);});
  return()=>{live=false;};
 },[room]);
 if(!admins.length)return null;
 return <section className="m-4 rounded-2xl border border-border bg-card px-3 py-2">
  <h2 className="px-1 py-1 text-sm font-semibold">{L("Who can start prayer rooms","Quién puede iniciar salas de oración","Quem pode iniciar salas de oração")}</h2>
  {failed&&<p role="alert" className="px-1 py-2 text-xs text-destructive">{L("Permissions could not be updated.","No se pudieron actualizar los permisos.","Não foi possível atualizar as permissões.")}</p>}
  {grants&&admins.map(admin=>{
   const allowed=grants.includes(admin.id);
   return <label key={admin.id} className="flex min-h-11 items-center gap-3 border-t border-border px-1 text-sm">
    <input type="checkbox" checked={allowed} disabled={busy!==null} onChange={event=>{
     if(busy)return;
     const next=event.currentTarget.checked;
     setBusy(admin.id);setFailed(false);
     void changePrayerGrant(room,admin.id,next).then(ok=>{
      if(!ok){setFailed(true);return;}
      setGrants(old=>next?[...new Set([...(old??[]),admin.id])]:(old??[]).filter(id=>id!==admin.id));
     }).catch(()=>setFailed(true)).finally(()=>setBusy(null));
    }}/>
    <span className="min-w-0 truncate">{admin.name}</span>
   </label>;
  })}
 </section>;
}
