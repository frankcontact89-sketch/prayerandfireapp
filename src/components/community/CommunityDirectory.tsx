import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";

const labels = {
  en: ["Community information","Search by name","Members listed","Administrator","Message","Invite to Community","Directory privacy","Your chosen display name","Allow people to contact me from this directory","Save","Hide my listing","More members","No visible members found.","Could not complete this action. Please try again.","Invitation link copied.","This member is not accepting private messages from the directory.","Leave your name blank to stay hidden. Only signed-in Community users can see listings."],
  es: ["Información de Community","Buscar por nombre","Miembros en el directorio","Administrador","Mensaje","Invitar a Community","Privacidad del directorio","Nombre que quieres mostrar","Permitir que me escriban desde este directorio","Guardar","Ocultar mi nombre","Ver más miembros","No se encontraron miembros visibles.","No se pudo completar la acción. Inténtalo de nuevo.","Enlace de invitación copiado.","Este miembro no acepta mensajes privados desde el directorio.","Deja el nombre en blanco para no aparecer. Solo los usuarios de Community con sesión iniciada pueden ver el directorio."],
  pt: ["Informações da Comunidade","Buscar por nome","Membros no diretório","Administrador","Mensagem","Convidar para a Comunidade","Privacidade do diretório","Nome que você deseja exibir","Permitir que me enviem mensagens pelo diretório","Salvar","Ocultar meu nome","Ver mais membros","Nenhum membro visível encontrado.","Não foi possível concluir a ação. Tente novamente.","Link de convite copiado.","Este membro não recebe mensagens privadas pelo diretório.","Deixe o nome em branco para não aparecer. Apenas usuários da Comunidade com sessão iniciada podem ver o diretório."],
} as const;

type Member = { id: string; name: string; admin: boolean | null; canMessage: boolean };
type Listing = { total: number; mine: { name: string; canMessage: boolean } | null; members: Member[] };
const rpc = (supabase.rpc as unknown as (name: string, args: Record<string, unknown>) => Promise<{data: unknown;error: unknown}>).bind(supabase);
const pageSize = 30;
const link = "https://prayerandfire.app/community";
const small = "min-h-11 rounded-lg border border-border px-3 text-sm font-medium text-foreground disabled:opacity-50";

export function CommunityDirectory({lang,onClose,onMessage}: {lang:string;onClose:()=>void;onMessage:(member:Member)=>void}) {
  const l = labels[lang as keyof typeof labels] || labels.en;
  const [query,setQuery] = useState("");
  const [term,setTerm] = useState("");
  const [offset,setOffset] = useState(0);
  const [revision,setRevision] = useState(0);
  const [items,setItems] = useState<Member[]>([]);
  const [total,setTotal] = useState<number>();
  const [more,setMore] = useState(false);
  const [loaded,setLoaded] = useState(false);
  const [name,setName] = useState("");
  const [dm,setDm] = useState(false);
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [status,setStatus] = useState("");

  useEffect(() => {
    const id = setTimeout(() => {setOffset(0);setTerm(query.trim());},250);
    return () => clearTimeout(id);
  },[query]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    if (offset === 0) setItems([]);
    void (async () => {
      try {
        const {data,error} = await rpc("community_directory_page",{_query:term,_offset:offset});
        if (!live) return;
        if(error || !data) throw error;
        const page = data as Listing;
        setTotal(page.total);
        setMore(page.members.length > pageSize);
        setItems(previous => offset ? [...new Map([...previous,...page.members.slice(0,pageSize)].map(x=>[x.id,x])).values()] : page.members.slice(0,pageSize));
        if (!loaded) {
          setName(page.mine?.name || "");
          setDm(page.mine?.canMessage ?? false);
          setLoaded(true);
        }
      } catch {
        if (live) {setStatus(l[13]);setMore(false);}
      } finally {
        if(live) setLoading(false);
      }
    })();
    return () => {live=false;};
    // Preferences populate once; list pagination must not reset unsaved input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[term,offset,revision,l]);

  async function save(nextName: string,nextDm: boolean) {
    setBusy(true);setStatus("");
    try {
      const {error} = await rpc("community_directory_set",{_name:nextName,_dm:nextDm});
      if(error) throw error;
      setName(nextName);setDm(Boolean(nextName && nextDm));setOffset(0);setRevision(r=>r+1);
    } catch {setStatus(l[13]);}
    finally {setBusy(false);}
  }

  async function message(member: Member) {
    setBusy(true);setStatus("");
    try {
      const {data,error}=await rpc("community_directory_dm_allowed",{_peer:member.id});
      if(error) throw error;
      if(data===true) onMessage(member); else setStatus(l[15]);
    } catch {setStatus(l[13]);}
    finally {setBusy(false);}
  }

  async function share() {
    setStatus("");
    try {
      if(Capacitor.isNativePlatform()) await Share.share({title:"Prayer & Fire Community",url:link});
      else if(navigator.share) await navigator.share({title:"Prayer & Fire Community",url:link});
      else {await navigator.clipboard.writeText(link);setStatus(l[14]);}
    } catch (error) {
      if (!(error instanceof DOMException && error.name==="AbortError")) setStatus(l[13]);
    }
  }

  return <Dialog open onOpenChange={open=>{if(!open)onClose();}}>
    <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-background text-foreground">
      <DialogTitle>{l[0]}</DialogTitle>
      <DialogDescription>{l[16]}</DialogDescription>
      <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{l[2]}{total===undefined ? "" : ` · ${new Intl.NumberFormat(lang).format(total)}`}</span><button type="button" onClick={()=>void share()} className={small}>{l[5]}</button></div>
      <label className="block text-sm">{l[1]}<input type="search" autoComplete="off" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-secondary px-3 text-foreground" maxLength={60} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <p role="status" aria-live="polite" className="empty:hidden text-sm text-foreground">{status}</p>
      <ul className="divide-y divide-border" aria-busy={loading}>
        {items.map(member=><li key={member.id} className="flex min-h-12 items-center justify-between gap-2 py-1"><span className="min-w-0 break-words text-sm font-semibold">{member.name}{member.admin&&<small className="ml-2 text-muted-foreground">{l[3]}</small>}</span>{member.canMessage&&<button type="button" disabled={busy} onClick={()=>void message(member)} className={small}>{l[4]}</button>}</li>)}
        {loaded&&!loading&&!items.length&&<li className="text-sm text-muted-foreground">{l[12]}</li>}
      </ul>
      {more&&<button type="button" className={small} disabled={loading} onClick={()=>setOffset(current=>current+pageSize)}>{l[11]}</button>}
      {loaded&&<details className="rounded-lg border border-border bg-card p-3">
        <summary className="cursor-pointer font-semibold">{l[6]}</summary>
        <form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();void save(name.trim(),dm);}}>
          <label className="block text-sm">{l[7]}<input value={name} maxLength={60} autoComplete="off" onChange={e=>setName(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-secondary px-3 text-foreground"/></label>
          <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={dm} onChange={e=>setDm(e.target.checked)}/>{l[8]}</label>
          <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className={small}>{l[9]}</button><button type="button" disabled={busy} className={small} onClick={()=>void save("",false)}>{l[10]}</button></div>
        </form>
      </details>}
    </DialogContent>
  </Dialog>;
}
