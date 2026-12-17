import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const copy = {
  en: ["Set up authenticator", "Scan this QR code in your authenticator, or enter the setup key manually.", "Show setup key", "Hide setup key", "Authenticator code", "Verify code", "Authenticator verified. Use a fresh code to set up or recover your PIN.", "Could not complete authenticator setup. Check your code and try again.", "An authenticator is already verified.", "Sign in again with your password before setting up an authenticator.", "Verifying may sign this account out on other devices."],
  es: ["Configurar autenticador", "Escanea este QR en tu autenticador o introduce la clave de configuración manualmente.", "Mostrar clave de configuración", "Ocultar clave de configuración", "Código del autenticador", "Verificar código", "Autenticador verificado. Usa un código nuevo para configurar o recuperar tu PIN.", "No se pudo completar la configuración. Revisa el código y vuelve a intentarlo.", "Ya hay un autenticador verificado.", "Vuelve a iniciar sesión con tu contraseña antes de configurar el autenticador.", "La verificación puede cerrar las otras sesiones de esta cuenta."],
  pt: ["Configurar autenticador", "Escaneie o QR no autenticador ou digite a chave de configuração manualmente.", "Mostrar chave de configuração", "Ocultar chave de configuração", "Código do autenticador", "Verificar código", "Autenticador verificado. Use um novo código para configurar ou recuperar o PIN.", "Não foi possível concluir a configuração. Confira o código e tente novamente.", "Já existe um autenticador verificado.", "Entre novamente com sua senha antes de configurar o autenticador.", "A verificação pode encerrar as outras sessões desta conta."],
};

export function AdminAuthenticatorSetup({ language, owner }: { language: string; owner: string }) {
  const t = copy[language === "es" || language === "pt" ? language : "en"];
  const [draft, setDraft] = useState<{ id: string; key: string; qr?: string }>();
  const [keyVisible, setKeyVisible] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"verified" | "existing" | "error" | "signIn">();
  const pending = useRef(false);
  const operation = useRef(0);

  useEffect(() => {
    const hide = () => { if (document.hidden) setKeyVisible(false); };
    document.addEventListener("visibilitychange", hide);
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION" && session?.user.id !== owner) {
        operation.current += 1;
        setDraft(undefined);
        setCode("");
        setKeyVisible(false);
      }
    });
    return () => {
      operation.current += 1;
      document.removeEventListener("visibilitychange", hide);
      data.subscription.unsubscribe();
    };
  }, [owner]);

  async function act() {
    if (pending.current || document.hidden || (draft && !/^\d{6}$/.test(code))) return;
    const turn = ++operation.current;
    pending.current = true;
    setBusy(true);
    setStatus(undefined);
    try {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (turn !== operation.current) return;
      if (identityError || identity.user?.id !== owner) throw Error();
      if (draft) {
        const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: draft.id, code });
        if (turn !== operation.current) return;
        if (error) throw Error();
        setDraft(undefined);
        setKeyVisible(false);
        setStatus("verified");
      } else {
        const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors();
        if (turn !== operation.current) return;
        if (factorError) throw Error();
        if (factors.totp.some(factor => factor.status === "verified")) {
          setStatus("existing");
          return;
        }
        const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (turn !== operation.current) return;
        if (assuranceError) throw Error();
        const now = Math.floor(Date.now() / 1000);
        const recentSignIn = assurance.currentAuthenticationMethods.some(
          entry => entry.method === "password" && entry.timestamp <= now + 30 && now - entry.timestamp <= 300,
        );
        if (!recentSignIn) { setStatus("signIn"); return; }
        const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "Prayer & Fire" });
        if (turn !== operation.current) return;
        if (error || data?.type !== "totp" || !data.totp.uri.startsWith("otpauth://totp/") || !/^[A-Z2-7]+=*$/i.test(data.totp.secret)) throw Error();
        // Render the Auth-provided URI locally. Never send it to a QR service, log it, or persist it.
        setDraft({ id: data.id, key: data.totp.secret });
        const qr = await QRCode.toDataURL(data.totp.uri, { width: 240, margin: 2 }).catch(() => undefined);
        if (turn === operation.current && qr) setDraft({ id: data.id, key: data.totp.secret, qr });
      }
    } catch {
      if (turn === operation.current) setStatus("error");
    } finally {
      pending.current = false;
      setBusy(false);
      setCode("");
    }
  }

  return <div className="space-y-3">
    {!draft && status !== "verified" && status !== "existing" &&
      <Button type="button" variant="outline" disabled={busy} onClick={() => void act()}>{t[0]}</Button>}
    {draft && <form className="space-y-3" onSubmit={event => { event.preventDefault(); void act(); }}>
      <p className="text-sm">{t[1]}</p>
      {draft.qr && <img src={draft.qr} alt="" width={240} height={240} className="max-w-full rounded-md" />}
      <Button type="button" variant="outline" aria-expanded={keyVisible} onClick={() => setKeyVisible(!keyVisible)}>{t[keyVisible ? 3 : 2]}</Button>
      {keyVisible && <p className="select-text break-all font-mono">{draft.key}</p>}
      <Input aria-label={t[4]} type="password" inputMode="numeric" autoComplete="off" maxLength={6}
        disabled={busy} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
      <p className="text-sm text-muted-foreground">{t[10]}</p>
      <Button type="submit" disabled={busy || code.length !== 6}>{t[5]}</Button>
    </form>}
    {status && <p role={status === "error" ? "alert" : "status"}>{t[status === "error" ? 7 : status === "verified" ? 6 : status === "signIn" ? 9 : 8]}</p>}
  </div>;
}
