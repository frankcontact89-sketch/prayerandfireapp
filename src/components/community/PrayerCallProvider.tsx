import {toast} from "sonner";
import {admitPrayerRoom, managedPrayerSessions} from "./prayerRoomLifecycle";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useAppLanguage } from "@/lib/app-language";
import { supabase } from "@/integrations/supabase/client";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import VoiceRoom from "./VoiceRoom";

import { CallContext, type Call } from "./usePrayerCall";

export default function PrayerCallProvider({ children }: { children: ReactNode }) {
  const { language } = useAppLanguage();
  const [call, setCall] = useState<Call | null>(null);
  const [connectedRoomId, setConnectedRoomId] = useState<string>();
  const [pending, setPending] = useState<Call | null>(null);
  const [minimizedCallHost, setMinimizedCallHost] = useState<HTMLDivElement | null>(null);
  const [minimized, setMinimized] = useState(false);
  const openSequence=useRef(0);
  const authUser=useRef<string>();
  const channelClosed = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const uid=session?.user.id;
      if(uid!==authUser.current){authUser.current=uid;openSequence.current++;}
      if (event === "SIGNED_OUT") { setCall(null); setPending(null); }
      else if (session) setCall(current => current?.userId === session.user.id ? current : null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const enter = useCallback((next: Call, startMinimized: boolean) => {
    if (!managedPrayerSessions){setCall(next);setMinimized(startMinimized);return;}
    const seq=++openSequence.current;
    void (async ()=>{
      const {data:{session}}=await supabase.auth.getSession();
      if(seq!==openSequence.current||session?.user.id!==next.userId)return;
      const id=await admitPrayerRoom(next.groupId,next.startRoom?"start":"join");
      if(seq!==openSequence.current||authUser.current!==next.userId)return;
      if(!id){
        toast.error(language==="es"?"La sala no está disponible o no tienes permiso."
          :language==="pt"?"A sala não está disponível ou você não tem permissão.":"The room is unavailable or you don’t have permission.");
        return;
      }
      setCall({...next,sessionId:id});
      setMinimized(startMinimized);
    })().catch(()=>{});
  }, [language]);
  const openCall = useCallback((next: Call, startMinimized = false) => {
    if (call && call.groupId !== next.groupId) {setPending(next);return;}
    if (call) {setMinimized(startMinimized);return;}
    enter(next,startMinimized);
  }, [call,enter]);
  const closeGroupCall = useCallback((groupId: string) => {
    setCall(current => current?.groupId === groupId ? null : current);
    setPending(current => current?.groupId === groupId ? null : current);
  }, []);
  const t = (en: string, es: string, pt: string) => language === "es" ? es : language === "pt" ? pt : en;
  return <CallContext.Provider value={{ activeRoomId: call?.groupId, connectedRoomId: call?.groupId === connectedRoomId ? connectedRoomId : undefined, openCall, closeGroupCall, channelClosed, setMinimizedCallHost }}>
    {children}
    {call && <VoiceRoom key={`${call.userId}:${call.groupId}:${call.sessionId ?? ""}`} {...call} language={language} channelClosed={channelClosed} minimized={minimized} minimizedCallHost={minimizedCallHost} onConnectedRoomChange={setConnectedRoomId}
      onMinimize={() => setMinimized(true)} onRestore={() => setMinimized(false)} onClose={() => setCall(null)} />}
    <AlertDialog open={!!pending} onOpenChange={open => { if (!open) setPending(null); }}>
      <AlertDialogContent className="z-[190]">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Switch prayer rooms?", "¿Cambiar de sala de oración?", "Mudar de sala de oração?")}</AlertDialogTitle>
          <AlertDialogDescription>{t(
            `You will leave ${call?.name ?? ""} and join ${pending?.name ?? ""} with your microphone muted.`,
            `Saldrás de ${call?.name ?? ""} y entrarás en ${pending?.name ?? ""} con el micrófono silenciado.`,
            `Você sairá de ${call?.name ?? ""} e entrará em ${pending?.name ?? ""} com o microfone silenciado.`,
          )}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Stay here", "Quedarme", "Permanecer")}</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (pending) enter(pending,false); setPending(null); }}>
            {t("Switch rooms", "Cambiar de sala", "Mudar de sala")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </CallContext.Provider>;
}
