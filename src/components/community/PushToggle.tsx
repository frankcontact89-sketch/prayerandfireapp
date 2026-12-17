import React, { useEffect, useState } from "react";
import { Bell, BellOff, ExternalLink, RefreshCw } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import {
  disablePush,
  enablePush,
  getPushUiState,
  openNotificationSettings,
  type PushPermission,
} from "@/lib/push";

type Lang = "en" | "es" | "pt";

export default function PushToggle({ lang = "en" as Lang }: { lang?: Lang }) {
  const L = (en: string, es: string, pt: string) => (lang === "es" ? es : lang === "pt" ? pt : en);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [permission, setPermission] = useState<PushPermission>("prompt");
  const [on, setOn] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const refreshState = async () => {
    try {
      const state = await Promise.race([getPushUiState(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Push status timeout")), 8000))]);
      setSupported(state.supported);
      setPermission(state.permission);
      setOn(state.enabled);
      return state;
    } catch {
      setSupported(null);
      setOn(false);
      setFailed(true);
      setNote(L("Unable to check notifications. Try again.", "No se pudo comprobar las notificaciones. Inténtalo de nuevo.", "Não foi possível verificar as notificações. Tente novamente."));
      return {supported:true,permission:"prompt" as PushPermission,enabled:false};
    }
  };

  useEffect(() => {
    const refreshOnReturn = () => {
      if (document.visibilityState === "visible" && !busy) void refreshState();
    };
    refreshOnReturn();
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => document.removeEventListener("visibilitychange", refreshOnReturn);
  }, [busy]);

  const change = async (v: boolean) => {
    setNote("");
    setFailed(false);

    if (!v) {
      setBusy(true);
      try {
        await disablePush();
        setOn(false);
      } catch {
        setFailed(true);
        setNote(L("Could not turn off alerts for this iPhone. Try again.", "No se pudieron desactivar las alertas de este iPhone. Inténtalo de nuevo.", "Não foi possível desativar os alertas neste iPhone. Tente novamente."));
        return;
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    let status: PushPermission;
    try {
      status = await enablePush(10000);
    } catch {
      status = "prompt";
    }
    setBusy(false);

    const state = await refreshState();

    if (status === "granted" && state.enabled) {
      setOn(true);
      return;
    }

    setOn(false);

    if (status === "denied" || state.permission === "denied") {
      setPermission("denied");
      setNote(L(
        "Notifications are blocked in iPhone Settings.",
        "Las notificaciones están bloqueadas en los Ajustes del iPhone.",
        "As notificações estão bloqueadas nos Ajustes do iPhone.",
      ));
      return;
    }

    if (status === "unsupported" || !state.supported) {
      setSupported(false);
      return;
    }

    setFailed(true);
    setNote(L(
      "Could not connect notifications on this device. Try again later.",
      "No se pudieron conectar las notificaciones en este dispositivo. Inténtalo de nuevo más tarde.",
      "Não foi possível conectar as notificações neste dispositivo. Tente novamente mais tarde.",
    ));
  };

  const openSettings = async () => {
    const opened = await openNotificationSettings();
    if (!opened) {
      setNote(L(
        "Open iPhone Settings → Prayer & Fire → Notifications.",
        "Abre Ajustes del iPhone → Prayer & Fire → Notificaciones.",
        "Abra Ajustes do iPhone → Prayer & Fire → Notificações.",
      ));
    }
  };

  if (supported === false || (supported === null && !failed)) return null;

  return (
    <div className="rounded-2xl bg-card text-card-foreground border border-border overflow-hidden">
      <div className="px-4 pt-4 pb-3">
        <div className="text-[11px] uppercase tracking-[0.18em] text-[#DBB375] font-black">
          {L("Community notifications", "Notificaciones de la Comunidad", "Notificações da Comunidade")}
        </div>
      </div>

      {supported === true && <div className="px-4 pb-4 flex items-center gap-3">
        {on ? <Bell className="w-5 h-5 text-[#DBB375]" /> : <BellOff className="w-5 h-5 text-muted-foreground" />}
        <div className="flex-1 min-w-0">
          <div className="font-bold text-sm">
            {L("Allow alerts on this device", "Permitir alertas en este dispositivo", "Permitir alertas neste dispositivo")}
          </div>
        </div>
        <Switch
          aria-label={L("Allow alerts on this device", "Permitir alertas en este dispositivo", "Permitir alertas neste dispositivo")}
          className="data-[state=checked]:bg-[#A87528] data-[state=unchecked]:bg-[#606068] [&>span]:bg-white"
          checked={on}
          onCheckedChange={change}
          disabled={busy}
        />
      </div>}

      {busy && (
        <div className="px-4 pb-3 text-xs text-muted-foreground flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          {L(
            "Connecting notifications…",
            "Conectando las notificaciones…",
            "Conectando as notificações…",
          )}
        </div>
      )}

      {!busy && note && (
        <div className={`px-4 pb-3 text-xs ${failed ? "text-destructive" : "text-foreground"}`}>
          {note}
        </div>
      )}

      {!busy && permission === "denied" && (
        <div className="px-4 pb-4">
          <button
            onClick={openSettings}
            className="h-10 px-4 rounded-xl bg-[#681B3D] text-white text-xs font-black inline-flex items-center gap-2"
          >
            <ExternalLink className="w-4 h-4" />
            {L("Open iPhone Settings", "Abrir Ajustes del iPhone", "Abrir Ajustes do iPhone")}
          </button>
        </div>
      )}

      {!busy && failed && permission !== "denied" && (
        <div className="px-4 pb-4">
          <button
            onClick={() => { if (supported === null) { void refreshState(); } else { void change(!on); } }}
            className="h-10 px-4 rounded-xl bg-[#681B3D] text-white text-xs font-black"
          >
            {L("Try again", "Intentar de nuevo", "Tentar novamente")}
          </button>
        </div>
      )}
    </div>
  );
}
