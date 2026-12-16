import React, { useRef, useState } from "react";
import { ArrowLeft, Camera, X } from "lucide-react";

export type CreatedGroup = {
  id: string;
  name: string;
  subtitle: string;
  unread: number;
  pinned?: boolean;
  avatar?: string;
  lastTime: string;
  memberIds?: string[];
};

type Person = { id: string; name: string; avatar?: string | null };
type Props = { open: boolean; onClose: () => void; onCreate: (group: CreatedGroup) => boolean | Promise<boolean>; language: "en" | "es" | "pt" };

const words = {
  en: { newGroup:"New group", choose:"Add members", next:"Next", name:"Group name", subject:"Add a name and optional description", desc:"Group description (optional)", create:"Create group", search:"Search people", selected:"selected", photo:"Add group photo", noPeople:"No other Prayer & Fire users found yet", loading:"Loading people…" },
  es: { newGroup:"Nuevo grupo", choose:"Agregar miembros", next:"Siguiente", name:"Nombre del grupo", subject:"Agrega un nombre y una descripción opcional", desc:"Descripción del grupo (opcional)", create:"Crear grupo", search:"Buscar personas", selected:"seleccionados", photo:"Agregar foto del grupo", noPeople:"Todavía no se encontraron otros usuarios de Prayer & Fire", loading:"Cargando personas…" },
  pt: { newGroup:"Novo grupo", choose:"Adicionar membros", next:"Avançar", name:"Nome do grupo", subject:"Adicione um nome e uma descrição opcional", desc:"Descrição do grupo (opcional)", create:"Criar grupo", search:"Buscar pessoas", selected:"selecionados", photo:"Adicionar foto do grupo", noPeople:"Ainda não foram encontrados outros usuários do Prayer & Fire", loading:"Carregando pessoas…" },
};

export default function CreateGroupModal({ open, onClose, onCreate, language }: Props) {
  const t = words[language];
  const [name,setName]=useState("");
  const [description,setDescription]=useState("");
  const [creating,setCreating]=useState(false);
  const [groupPhoto,setGroupPhoto]=useState<string | null>(null);
  const [groupId,setGroupId]=useState(() => crypto.randomUUID());
  const photoRef=useRef<HTMLInputElement>(null);
  if(!open) return null;

  const reset=()=>{setName("");setDescription("");if(groupPhoto)URL.revokeObjectURL(groupPhoto);setGroupPhoto(null);setGroupId(crypto.randomUUID())};
  const close=()=>{reset();onClose();};
  const finish=async()=>{
    if(!name.trim() || creating) return;
    setCreating(true);
    try {
      const created = await onCreate({id:groupId,name:name.trim(),subtitle:description.trim(),unread:0,lastTime:"",avatar:groupPhoto||undefined});
      if (created) close();
    } finally { setCreating(false); }
  };

  return <div className="fixed inset-0 z-[100] bg-[#10060a] text-white flex flex-col" style={{paddingTop:"env(safe-area-inset-top)"}}>
    <header className="shrink-0 h-14 px-3 flex items-center gap-3 border-b border-white/10 bg-[#10060a]">
      <button onClick={close} aria-label={language==="es"?"Atrás":language==="pt"?"Voltar":"Back"} className="w-11 h-11 grid place-items-center rounded-full bg-[#23151b]"><ArrowLeft/></button>
      <div className="flex-1 min-w-0"><h2 className="font-black text-base truncate">{t.newGroup}</h2><p className="text-[11px] text-zinc-400 truncate">{t.subject}</p></div>
      <button onClick={close} aria-label={language==="es"?"Cerrar":language==="pt"?"Fechar":"Close"} className="w-11 h-11 grid place-items-center text-zinc-400"><X/></button>
    </header>

    <main className="flex-1 min-h-0 overflow-y-auto px-5 py-8 max-w-xl w-full mx-auto" style={{paddingBottom:"calc(24px + env(safe-area-inset-bottom))"}}>
      <button onClick={()=>photoRef.current?.click()} className="mx-auto w-24 h-24 rounded-full bg-zinc-900 border border-white/10 grid place-items-center text-[#E5BB70] overflow-hidden">{groupPhoto?<img src={groupPhoto} className="w-full h-full object-cover" alt=""/>:<Camera className="w-8 h-8"/>}<span className="sr-only">{t.photo}</span></button>
      <input ref={photoRef} type="file" accept="image/*" className="hidden" onChange={e=>{const f=e.target.files?.[0];if(f){if(groupPhoto)URL.revokeObjectURL(groupPhoto);setGroupPhoto(URL.createObjectURL(f));}e.target.value=""}}/>
      <label className="block mt-8 text-sm font-bold text-zinc-300">{t.name}</label><input autoFocus maxLength={80} value={name} onChange={e=>setName(e.target.value)} className="mt-2 w-full h-14 rounded-2xl bg-zinc-900 border border-white/10 px-4 outline-none focus:border-[#E5BB70]"/>
      <label className="block mt-5 text-sm font-bold text-zinc-300">{t.desc}</label><textarea maxLength={2000} value={description} onChange={e=>setDescription(e.target.value)} rows={4} className="mt-2 w-full rounded-2xl bg-zinc-900 border border-white/10 p-4 outline-none focus:border-[#E5BB70] resize-none"/>
      <button disabled={!name.trim()||creating} onClick={finish} className="mt-8 w-full h-14 rounded-2xl bg-[#5C061F] disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-black text-base">{creating?"…":t.create}</button>
    </main>
  </div>;
}