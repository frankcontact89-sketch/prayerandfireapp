import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PinAttempt, PinPurpose } from "@/lib/admin-pin-isolated";

const digits = (value: string) => /^[0-9]{6}$/.test(value);
const words = {
  en: ["Administrator PIN", "Unlock", "Set up PIN", "Change PIN", "Recover access", "Six-digit PIN", "Authenticator code", "Continue", "Back", "PIN verification is unavailable.", "Verification failed. Check your information and try again.", "PIN saved. Unlock to continue."],
  es: ["PIN de administración", "Desbloquear", "Configurar PIN", "Cambiar PIN", "Recuperar acceso", "PIN de seis dígitos", "Código del autenticador", "Continuar", "Volver", "La verificación del PIN no está disponible.", "No se pudo verificar. Revisa los datos y vuelve a intentarlo.", "PIN guardado. Desbloquea para continuar."],
  pt: ["PIN de administração", "Desbloquear", "Configurar PIN", "Alterar PIN", "Recuperar acesso", "PIN de seis dígitos", "Código do autenticador", "Continuar", "Voltar", "A verificação do PIN não está disponível.", "Não foi possível verificar. Confira os dados e tente novamente.", "PIN salvo. Desbloqueie para continuar."],
};

export function AdminPinBoundary({language, activeAdmin, verify, verifiedFactor, onSessionChange, onRemoteLock, renderAuthenticator, authenticatorReady = true, renderPanel, onBack}: {
  language:string; activeAdmin:boolean;
  verify:((attempt:PinAttempt)=>Promise<boolean>)|null;
  verifiedFactor:()=>Promise<string|undefined>;
  onSessionChange:(listener:(keepEnrollmentStep?:boolean)=>void)=>()=>void;
  onRemoteLock?:()=>void;
  renderAuthenticator?: ReactNode;
  authenticatorReady?: boolean;
  renderPanel:(onBack:()=>void)=>ReactNode;
  onBack:()=>void;
}) {
  const fieldId = useId();
  const copy = (en: string, es: string, pt: string) => language === "es" ? es : language === "pt" ? pt : en;
  const t=words[language==="es"||language==="pt"?language:"en"];
  const [purpose,setPurpose]=useState<PinPurpose>("unlock");
  const [pin,setPin]=useState("");
  const [otp,setOtp]=useState("");
  const [busy,setBusy]=useState(false);
  const [unlocked,setUnlocked]=useState(false);
  const [status,setStatus]=useState<"error"|"saved">();
  const version=useRef(0);
  const pending=useRef(false);
  const until=useRef(0);
  const timeout=useRef<number>();
  const lock=useCallback((keepEnrollmentStep=false)=>{
    if (until.current || pending.current) onRemoteLock?.();
    version.current++; until.current=0; window.clearTimeout(timeout.current);
    setUnlocked(false); setPin(""); setOtp(""); setStatus(undefined);
    setPurpose(previous => keepEnrollmentStep && (previous === "setup" || previous === "recover") ? previous : "unlock");
  },[onRemoteLock]);
  useEffect(()=>{
    const hidden=()=>{if(document.hidden || until.current && Date.now()>=until.current)lock(document.hidden);};
    const pageHide=()=>lock();
    document.addEventListener("visibilitychange",hidden);
    window.addEventListener("pagehide",pageHide);
    const unsubscribe=onSessionChange(lock);
    return ()=>{
      version.current++; window.clearTimeout(timeout.current);
      document.removeEventListener("visibilitychange",hidden);
      window.removeEventListener("pagehide",pageHide);
      unsubscribe();
    };
  },[lock,onSessionChange]);
  useEffect(()=>{if(!activeAdmin)lock();},[activeAdmin,lock]);
  const back=()=>{lock();onBack();};
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (!verify || !activeAdmin || document.hidden || pending.current || !digits(pin) ||
      (purpose==="change" && Date.now()>=until.current) ||
      (purpose!=="unlock" && (!authenticatorReady || !digits(otp)))) return;
    const turn=version.current;
    pending.current=true;setBusy(true);setStatus(undefined);
    try {
      const factor=purpose==="unlock"?undefined:await verifiedFactor();
      if (turn!==version.current || document.hidden) return;
      const ok=(purpose==="unlock" || !!factor) && await verify({purpose,pin,otp,factor});
      if (turn!==version.current || document.hidden) return;
      if (!ok) setStatus("error");
      else if (purpose==="unlock") {
        until.current=Date.now()+285000;
        timeout.current=window.setTimeout(lock,285000);
        setUnlocked(true);
      } else { lock();setStatus("saved"); }
    } catch { if(turn===version.current)setStatus("error"); }
    finally { pending.current=false;setBusy(false);setPin("");setOtp(""); }
  }

  if (activeAdmin && verify && unlocked && Date.now() < until.current) return <>
    <div className="mx-auto max-w-sm px-4 pt-3">
      <Button type="button" variant="outline" onClick={()=>{
        setStatus(undefined);setPin("");setOtp("");setPurpose("change");setUnlocked(false);
      }}>{t[3]}</Button>
    </div>
    {renderPanel(back)}
  </>;
  const allowed=activeAdmin && !!verify;
  return <section className="mx-auto max-w-sm space-y-3 rounded-xl border bg-card p-4 text-card-foreground">
    <Button type="button" variant="ghost" onClick={back}>{t[8]}</Button>
    <h2 className="text-xl font-semibold">{t[0]}</h2>
    {!allowed ? <p role="status">{t[9]}</p> : <>
      <label className="block text-sm" htmlFor={`${fieldId}-purpose`}>{copy("What would you like to do?", "¿Qué quieres hacer?", "O que deseja fazer?")}</label>
      <select id={`${fieldId}-purpose`} aria-label={t[0]} className="w-full rounded-lg border bg-background p-2 text-foreground"
        value={purpose} disabled={busy} onChange={e=>{
          setPurpose(e.target.value as PinPurpose);setPin("");setOtp("");setStatus(undefined);
        }}>
        {(["unlock","setup","change","recover"] as const).map((key,i)=>
          key==="change" && Date.now()>=until.current ? null : <option key={key} value={key}>{t[i+1]}</option>)}
      </select>
      {renderAuthenticator && purpose==="unlock" && <p className="text-sm text-muted-foreground">
        {copy("First time here? Select Set up PIN to get started.", "¿Es tu primera vez? Elige Configurar PIN para empezar.", "É a primeira vez? Escolha Configurar PIN para começar.")}
      </p>}
      {renderAuthenticator && <div hidden={purpose==="unlock"} className="space-y-2 rounded-lg border border-border p-3">
        <h3 className="text-sm font-semibold">{copy("1. Verify your authenticator", "1. Verifica tu autenticador", "1. Verifique seu autenticador")}</h3>
        {renderAuthenticator}
      </div>}
      {(purpose==="unlock" || authenticatorReady) && <form onSubmit={submit} className="space-y-3">
        {purpose!=="unlock" && renderAuthenticator && <h3 className="text-sm font-semibold">{copy("2. Enter your PIN and a fresh code", "2. Escribe tu PIN y un código nuevo", "2. Digite seu PIN e um novo código")}</h3>}
        <label className="block text-sm" htmlFor={`${fieldId}-pin`}>{t[5]}</label>
        <Input id={`${fieldId}-pin`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} required disabled={busy}
          value={pin} onChange={e=>setPin(e.target.value.replace(/[^0-9]/g,"").slice(0,6))}/>
        {purpose!=="unlock" && <>
          <p className="text-xs text-muted-foreground">{copy("Choose six digits for Prayer & Fire. This is not your iPhone passcode.", "Elige seis dígitos para Prayer & Fire. No uses el código de desbloqueo de tu iPhone.", "Escolha seis dígitos para o Prayer & Fire. Não use o código de desbloqueio do iPhone.")}</p>
          <label className="block text-sm" htmlFor={`${fieldId}-otp`}>{t[6]}</label>
          <Input id={`${fieldId}-otp`} type="password" inputMode="numeric" autoComplete="off" maxLength={6}
            required disabled={busy} value={otp} onChange={e=>setOtp(e.target.value.replace(/[^0-9]/g,"").slice(0,6))}/>
          {purpose==="setup" && <p className="text-xs text-muted-foreground">{copy("Saving registers this iPhone. Then select Unlock to check access.", "Al guardar se registra este iPhone. Luego elige Desbloquear para comprobar el acceso.", "Ao salvar, este iPhone será registrado. Depois, selecione Desbloquear para conferir o acesso.")}</p>}
        </>}
        <Button type="submit" disabled={busy || !digits(pin) || purpose!=="unlock" && !digits(otp)}>{t[7]}</Button>
        {status && <p role={status==="error"?"alert":"status"}>{t[status==="error"?10:11]}</p>}
      </form>}
    </>}
  </section>;
}
