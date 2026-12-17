import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { PullRefreshIndicator } from "@/components/PullRefreshIndicator";
import { withAuthDeadline } from "@/lib/auth-connection";
import React, { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Flame, ArrowLeft, Trash2, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { setLastReadAtNow } from "@/lib/notifications-last-seen";
import { useAppLanguage } from "@/lib/app-language";
import PushToggle from "@/components/community/PushToggle";

interface NotificationsScreenProps { t: (key: string) => string; onBack: () => void; }
interface Notification { id: string; title: string; message: string; type: string; link: string | null; is_read: boolean; created_at: string; user_id?: string | null; }

export function NotificationsScreen({ t, onBack }: NotificationsScreenProps) {
  const { language } = useAppLanguage();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedNotification, setSelectedNotification] = useState<Notification | null>(null);
  const { toast } = useToast();

  const active = useRef<AbortController>();
  const pending = useRef<Promise<void>>();
  const followUp = useRef(false);
  const errorCopy = useRef({ t, toast });
  errorCopy.current = { t, toast };

  const fetchNotifications = (afterChange = false): Promise<void> => {
    const lifetime = active.current;
    if (!lifetime || lifetime.signal.aborted) return Promise.resolve();
    if (pending.current) {
      if (afterChange) followUp.current = true;
      return pending.current;
    }
    const load = async () => {
      do {
        followUp.current = false;
        const query = new AbortController();
        const abort = () => query.abort();
        lifetime.signal.addEventListener("abort", abort, { once: true });
        const timeout = window.setTimeout(abort, 8000);
        try {
          const { data: { user }, error: authError } = await withAuthDeadline(supabase.auth.getUser(), 8000);
          if (query.signal.aborted) continue;
          if (authError) throw authError;
          if (!user) {
            setNotifications([]);
            return;
          }
          const { data, error } = await supabase.from("notifications").select("*")
            .or(`user_id.eq.${user.id},user_id.is.null`)
            .order("created_at", { ascending: false }).abortSignal(query.signal);
          if (error) throw error;
          if (!query.signal.aborted) setNotifications((data || []) as Notification[]);
        } catch {
          if (!lifetime.signal.aborted) {
            const copy = errorCopy.current;
            copy.toast({ title: copy.t("error"), description: copy.t("failedToLoadNotifications"), variant: "destructive" });
          }
        } finally {
          clearTimeout(timeout);
          lifetime.signal.removeEventListener("abort", abort);
          if (!lifetime.signal.aborted) setLoading(false);
        }
      } while (!lifetime.signal.aborted && followUp.current);
    };
    const result = load().finally(() => {
      if (pending.current === result) pending.current = undefined;
    });
    pending.current = result;
    return result;
  };

  useEffect(() => {
    const lifetime = new AbortController();
    active.current = lifetime;
    void fetchNotifications();
    const channel = supabase.channel("notifications-screen-changes")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => {
        void fetchNotifications(true);
      }).subscribe();
    return () => {
      lifetime.abort();
      pending.current = undefined;
      followUp.current = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  const { bind, refreshing, pull } = usePullToRefresh(() => fetchNotifications(), !loading && !selectedNotification);

  const markAsRead = async (id: string) => {
    const { error } = await supabase.from("notifications").update({ is_read: true }).eq("id", id);
    if (error) {
      console.error("[NotificationsScreen] markAsRead error:", error);
    }
    // Update local state immediately
    setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, is_read: true } : n));
  };

  const markAllAsRead = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;


    // Mark user-specific notifications as read in the backend
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("user_id", user.id)
      .eq("is_read", false);

    if (error) {
      console.error("Marking notifications as read failed", error);
      toast({ title: t("error"), description: t("contentLoadError"), variant: "destructive" });
      return;
    }

    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    toast({ title: t("success"), description: t("allMarkedAsRead") });
  };
  const deleteAllRead = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { error } = await supabase.from("notifications").delete().or(`user_id.eq.${user.id},user_id.is.null`).eq("is_read", true);
    if (error) {
      console.error("Deleting read notifications failed", error);
      toast({ title: t("error"), description: t("contentLoadError"), variant: "destructive" });
      return;
    }
    toast({ title: t("success"), description: t("readNotificationsDeleted") });
    void fetchNotifications(true);
  };
  const deleteNotification = async (id: string) => { await supabase.from("notifications").delete().eq("id", id); void fetchNotifications(true); };
  const openNotification = async (notification: Notification) => { 
    setSelectedNotification(notification); 
    // Only mark user-specific notifications as read in DB
    if (!notification.is_read && notification.user_id !== null) {
      await markAsRead(notification.id);
    }
    // Always update local last read timestamp
    setLastReadAtNow();
  };

  const unreadCount = notifications.filter(n => !n.is_read).length;

  if (selectedNotification) {
    return (
      <div className="fixed inset-0 pf-flame-surface bg-background z-50 flex flex-col">
        <div className="flex items-center justify-between p-4 border-b">
          <button onClick={() => setSelectedNotification(null)} className="text-primary hover:text-primary/80 transition-colors"><ArrowLeft className="w-6 h-6" /></button>
          <h2 className="text-lg font-semibold text-foreground">{t("notification")}</h2>
          <button onClick={() => setSelectedNotification(null)} className="text-muted-foreground hover:text-foreground transition-colors"><X className="w-6 h-6" /></button>
        </div>
        <div className="flex-1 overflow-auto p-6">
          <div className="max-w-2xl mx-auto space-y-4">
            <div className="flex items-center gap-3"><div className="p-3 rounded-full bg-primary text-primary-foreground"><Flame className="w-6 h-6" /></div><div><h3 className="text-xl font-bold text-foreground">{selectedNotification.title}</h3><p className="text-sm text-muted-foreground">{new Date(selectedNotification.created_at).toLocaleDateString()}</p></div></div>
            <div className="bg-muted/30 rounded-lg p-6"><p className="text-foreground text-lg leading-relaxed whitespace-pre-wrap">{selectedNotification.message}</p></div>
            {selectedNotification.link && /^https?:\/\//i.test(selectedNotification.link) && (
              <Button 
                onClick={() => {
                  window.open(selectedNotification.link!, "_blank");
                }} 
                className="w-full"
              >
                {t("viewMore")}
              </Button>
            )}
            <Button variant="destructive" onClick={() => { deleteNotification(selectedNotification.id); setSelectedNotification(null); }} className="w-full"><Trash2 className="w-4 h-4 mr-2" />{t("deleteNotification")}</Button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) return <div className="max-w-2xl mx-auto p-6"><div className="text-center text-muted-foreground">{t("loading")}</div></div>;

  return (
    <div {...bind} className="relative max-w-2xl mx-auto p-6">
      <PullRefreshIndicator refreshing={refreshing} pull={pull} />
      <div className="space-y-4">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-4">
          <button onClick={onBack} aria-label={t("back")} className="text-primary hover:text-primary/80 transition-colors p-2 -ml-2"><ArrowLeft className="w-6 h-6" /></button>
          <h2 className="text-2xl font-bold text-foreground">🔔 {t("notifications")}</h2>
        </div>
        <div className="flex gap-2 flex-wrap">
          {unreadCount > 0 && <Button variant="outline" size="sm" onClick={markAllAsRead}>{t("markAllRead")}</Button>}
          {notifications.filter(n => n.is_read).length > 0 && <Button variant="outline" size="sm" onClick={deleteAllRead} className="text-destructive hover:text-destructive"><Trash2 className="w-4 h-4 mr-1" />{t("deleteRead")}</Button>}
        </div>
      </div>
      <PushToggle lang={language} />
      {notifications.length === 0 ? <div className="text-center p-12 space-y-4"><Flame className="w-20 h-20 text-muted-foreground/30 mx-auto mb-4" /><p className="text-muted-foreground text-lg">{t("noNotificationsYet")}</p></div> : (
        <div className="space-y-3">
          {notifications.map((notification) => (
            <Card key={notification.id} className={`p-4 transition-all duration-200 hover:shadow-md cursor-pointer ${!notification.is_read ? "bg-primary/5 border-primary/20" : ""}`} onClick={() => openNotification(notification)}>
              <div className="flex items-start gap-3">
                <div className={`p-2 rounded-full relative ${!notification.is_read ? "bg-[#5C061F]/40 text-[#E5BB70]" : "bg-muted text-muted-foreground"}`}><Flame className="w-5 h-5" /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2"><h4 className={`font-semibold ${!notification.is_read ? "text-foreground" : "text-muted-foreground"}`}>{notification.title}</h4>{!notification.is_read && <div className="w-2 h-2 bg-primary rounded-full flex-shrink-0 mt-2" />}</div>
                  <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{notification.message}</p>
                  <div className="flex items-center gap-3 mt-3"><span className="text-xs text-muted-foreground">{new Date(notification.created_at).toLocaleDateString()}</span><button onClick={(e) => { e.stopPropagation(); deleteNotification(notification.id); }} className="text-xs text-destructive hover:text-destructive/80 transition-colors font-medium flex items-center gap-1"><Trash2 className="w-3 h-3" />{t("delete")}</button></div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      </div>
    </div>
  );
}
