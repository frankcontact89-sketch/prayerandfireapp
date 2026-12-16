import React, { useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Send } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAppLanguage } from "@/lib/app-language";
import { L } from "../content/lang";

export function AdminNotifications() {
  const { language } = useAppLanguage();
  const t = (en: string, es: string, pt: string) => L(language, en, es, pt);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending.current) return;
    const text = message.trim();
    if (!text || text.length > 500) return;
    pending.current = true;
    setSending(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const {data,error} = await supabase.from("notifications").insert({
        title: "Prayer & Fire",
        message: text,
        type: "admin_message",
        user_id: null,
        link: null,
        is_read: false,
      }).select("id").abortSignal(controller.signal).maybeSingle();
      if (error || !data?.id) throw new Error("notice_not_confirmed");
      toast({ title: t("Notice posted in the app", "Aviso publicado en la app", "Aviso publicado no aplicativo") });
      setMessage("");
    } catch {
      toast({
        title: t("Could not confirm the notice.", "No se pudo confirmar el aviso.", "Não foi possível confirmar o aviso."),
        description: t("Check the notification center before trying again.", "Revisa el centro de notificaciones antes de volver a intentarlo.", "Confira a central de notificações antes de tentar novamente."),
        variant:"destructive",
      });
    } finally {
      clearTimeout(timer);
      pending.current = false;
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold">{t("In-app notice", "Aviso en la app", "Aviso no aplicativo")}</h2>
      <div className="rounded-lg border border-border bg-card p-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="admin-notice" className="mb-2 block text-sm font-medium text-foreground">
              {t("Notice for all users", "Aviso para todos los usuarios", "Aviso para todos os usuários")}
            </label>
            <Textarea id="admin-notice" value={message} onChange={e => setMessage(e.target.value)}
              required rows={5} maxLength={500} disabled={sending} />
            <p className="mt-1 text-xs text-muted-foreground">{message.length}/500</p>
          </div>
          <Button type="submit" className="min-h-11 w-full" disabled={sending || !message.trim()}>
            <Send className="mr-2 size-4" aria-hidden="true" />
            {sending ? t("Posting…", "Publicando…", "Publicando…") : t("Post in the app", "Publicar en la app", "Publicar no aplicativo")}
          </Button>
        </form>
      </div>
      <p className="rounded-lg border border-border bg-muted/50 p-4 text-sm text-muted-foreground">
        {t(
          "This posts to the in-app notification center. It does not send a push alert to phones.",
          "Esto publica un aviso en el centro de notificaciones de la app. No envía alertas a los teléfonos.",
          "Isso publica um aviso na central de notificações do aplicativo. Não envia alertas aos celulares.",
        )}
      </p>
    </div>
  );
}
