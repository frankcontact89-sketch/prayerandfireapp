import { coalesceRefresh } from "./coalesceRefresh";
import { createConversationMemory } from "./conversationMemory";
import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { isBlockedContent } from "@/lib/content-filter";
import type { Database } from "@/integrations/supabase/types";

type Message = Database["public"]["Tables"]["community_direct_messages"]["Row"];

const directMemory = createConversationMemory<Message>();
let directOwner: string | undefined;
supabase.auth.onAuthStateChange((event, session) => {
  const uid = session?.user.id;
  if (event === "SIGNED_OUT" || (uid && uid !== directOwner)) {
    directOwner = uid;
    directMemory.clear();
  }
});

type DirectProps = { otherId: string; userId: string; name: string; language: string; onClose: () => void; inline?: boolean };
export default function DirectMessages(props: DirectProps) {
  return <DirectMessagesView key={props.userId + ':' + props.otherId} {...props} />;
}

function DirectMessagesView({ otherId, userId, name, language, onClose, inline = false }: {
  otherId: string;
  userId: string;
  name: string;
  language: string;
  onClose: () => void;
  inline?: boolean;
}) {
  const [messages, setMessages] = useState<Message[]>(() => directMemory.read(userId, otherId) ?? []);
  const active = useRef(false);
  const seq = useRef(0);
  const scheduleRefresh = useRef<(() => void) | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [sendError, setSendError] = useState(false);
  const t = (en: string, es: string, pt: string) => language === "es" ? es : language === "pt" ? pt : en;
  const load = useCallback(async () => {
    if (!active.current) return;
    const request = ++seq.current;
    const epoch = directMemory.epoch();
    const { data, error } = await supabase.from("community_direct_messages").select("*")
      .or(`and(sender_id.eq.${userId},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${userId})`)
      .order("created_at", { ascending: false }).limit(50);
    if (!active.current || request !== seq.current || epoch !== directMemory.epoch()) return;
    setLoadError(!!error);
    if (error?.code === "42501") { directMemory.clear(); setMessages([]); return; }
    if (data) {
      const rows = [...data].reverse();
      directMemory.write(userId, otherId, rows, epoch);
      setMessages(rows);
      const unread = data.filter(message => message.recipient_id === userId && !message.read_at).map(message => message.id);
      if (unread.length) await supabase.from("community_direct_messages").update({ read_at: new Date().toISOString() })
        .eq("recipient_id", userId).is("read_at", null).in("id", unread);
    }
  }, [userId, otherId]);
  useEffect(() => {
    active.current = true;
    const history = coalesceRefresh(load, () => setLoadError(true));
    const schedule = history.refresh;
    scheduleRefresh.current = schedule;
    const changed = (payload: { new: Record<string, unknown> }) => {
      const row = payload.new;
      if ((row.sender_id === userId && row.recipient_id === otherId) ||
          (row.sender_id === otherId && row.recipient_id === userId)) schedule();
    };
    const channel = supabase.channel(`direct-thread:${userId}:${otherId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "community_direct_messages", filter: `recipient_id=eq.${userId}` }, changed)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "community_direct_messages", filter: `sender_id=eq.${userId}` }, changed)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "community_direct_messages", filter: `recipient_id=eq.${userId}` }, changed)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "community_direct_messages", filter: `sender_id=eq.${userId}` }, changed)
      .subscribe(status => { if (status === "SUBSCRIBED") schedule(); });
    void history.start();
    const refresh = () => { if (!document.hidden) schedule(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      active.current = false;
      seq.current++;
      scheduleRefresh.current = null;
      history.stop();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      void supabase.removeChannel(channel);
    };
  }, [load, userId, otherId]);

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const epoch = directMemory.epoch();
    const body = draft.trim();
    if (!body || sending) return;
    if (isBlockedContent(body)) { setSendError(true); return; }
    setSending(true);
    try {
      const { data, error } = await supabase.from("community_direct_messages").insert({ recipient_id: otherId, body }).select("*").single();
      if (!active.current || epoch !== directMemory.epoch()) return;
      const failed = !!error || !data?.id;
      setSendError(failed);
      if (failed || !data) return;
      setDraft("");
      // A history response begun before this insert cannot replace the confirmed row.
      seq.current++;
      setMessages(current => current.some(row => row.id === data.id) ? current : [...current, data].slice(-50));
      scheduleRefresh.current?.();
      if (import.meta.env.VITE_PF_ISOLATED_STAGE !== "1") void supabase.functions.invoke("community-push", {
        body: { kind: "direct_message", message_id: data.id },
      }).catch(() => {});
    } catch { setSendError(true); }
    finally { setSending(false); }
  };

  const conversation = <>
        <ol className={inline ? "min-h-0 flex-1 overflow-y-auto space-y-2 px-4 py-4" : "max-h-[35dvh] overflow-y-auto space-y-2"}>
          {messages.map(message => <li key={message.id} className={`whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm ${message.sender_id === userId ? "ml-8 bg-primary text-primary-foreground" : "mr-8 bg-secondary"}`}>{message.body}</li>)}
        </ol>
        {loadError && <p role="alert" className="text-sm text-destructive">{t("Could not load messages", "No se cargaron los mensajes", "Não foi possível carregar as mensagens")}</p>}
        <form className={inline ? "flex gap-2 border-t border-border bg-card p-3" : "flex gap-2"} onSubmit={send}>
          <input value={draft} onChange={event => setDraft(event.currentTarget.value)} maxLength={2000} disabled={sending}
            className="min-h-11 min-w-0 flex-1 rounded-lg border bg-background px-3 text-base"
            aria-label={t("Message", "Mensaje", "Mensagem")} />
          <button disabled={sending || !draft.trim()} className="rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-50">
            {t("Send", "Enviar", "Enviar")}
          </button>
        </form>
        {sendError && <p role="alert" className="text-sm text-destructive">{t("Message could not be sent", "No se pudo enviar el mensaje", "Não foi possível enviar a mensagem")}</p>}
  </>;
  if (inline) return <section className="fixed inset-0 z-[105] flex flex-col bg-background text-foreground pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
    <header className="flex shrink-0 items-center gap-2 border-b border-border p-2">
      <button type="button" onClick={onClose} className="grid size-11 place-items-center rounded-full bg-secondary" aria-label={t("Back", "Atrás", "Voltar")}><ArrowLeft size={20} /></button>
      <h2 className="min-w-0 truncate text-base font-semibold">{name}</h2>
    </header>
    {conversation}
  </section>;
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="z-[195] w-[calc(100%-2rem)] max-w-md rounded-2xl" onClick={event => event.stopPropagation()}>
      <DialogTitle>{name}</DialogTitle>
      <DialogDescription>{t("Private messages", "Mensajes privados", "Mensagens privadas")}</DialogDescription>
      {conversation}
    </DialogContent>
  </Dialog>;
}
