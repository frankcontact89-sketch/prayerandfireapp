import { useEffect, useId, useRef, useState } from "react";
import QRCode from "qrcode";
import { supabase } from "@/integrations/supabase/client";
import { confirmOwnerPassword } from "@/lib/admin-authenticator-reauth.mjs";
import { PASSWORD_RECOVERY_URL } from "@/lib/password-recovery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const copy = {
  en: ["Set up authenticator", "Scan this QR code in your authenticator, or enter the setup key manually.", "Show setup key", "Hide setup key", "Authenticator code", "Verify code", "Authenticator verified. Use a fresh code to set up or recover your PIN.", "Could not complete authenticator setup. Check your code and try again.", "An authenticator is already verified.", "Sign in again with your password before setting up an authenticator.", "Verifying may sign this account out on other devices."],
  es: ["Configurar autenticador", "Escanea este QR en tu autenticador o introduce la clave de configuración manualmente.", "Mostrar clave de configuración", "Ocultar clave de configuración", "Código del autenticador", "Verificar código", "Autenticador verificado. Usa un código nuevo para configurar o recuperar tu PIN.", "No se pudo completar la configuración. Revisa el código y vuelve a intentarlo.", "Ya hay un autenticador verificado.", "Vuelve a iniciar sesión con tu contraseña antes de configurar el autenticador.", "La verificación puede cerrar las otras sesiones de esta cuenta."],
  pt: ["Configurar autenticador", "Escaneie o QR no autenticador ou digite a chave de configuração manualmente.", "Mostrar chave de configuração", "Ocultar chave de configuração", "Código do autenticador", "Verificar código", "Autenticador verificado. Use um novo código para configurar ou recuperar o PIN.", "Não foi possível concluir a configuração. Confira o código e tente novamente.", "Já existe um autenticador verificado.", "Entre novamente com sua senha antes de configurar o autenticador.", "A verificação pode encerrar as outras sessões desta conta."],
};

export function AdminAuthenticatorSetup({ language, owner, onVerifiedOwner }: {
  language: string; owner: string; onVerifiedOwner: (owner: string | undefined) => void;
}) {
  const codeId = useId();
  const L = (en: string, es: string, pt: string) => language === "es" ? es : language === "pt" ? pt : en;
  const t = copy[language === "es" || language === "pt" ? language : "en"];
  const [draft, setDraft] = useState<{ id: string; key: string; qr?: string }>();
  const [keyVisible, setKeyVisible] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [passwordRejected, setPasswordRejected] = useState(false);
  const [status, setStatus] = useState<"verified" | "existing" | "multiple" | "error" | "signIn">();
  const pending = useRef(false);
  const operation = useRef(0);

  useEffect(() => {
    const hide = () => { if (document.hidden) setKeyVisible(false); };
    document.addEventListener("visibilitychange", hide);
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION" && session?.user.id !== owner) {
        operation.current += 1;
        onVerifiedOwner(undefined);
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
  }, [owner, onVerifiedOwner]);

  async function act(password?: string) {
    if (pending.current || document.hidden || (draft && !/^\d{6}$/.test(code))) return;
    const turn = ++operation.current;
    pending.current = true;
    setBusy(true);
    setStatus(undefined);
    setPasswordRejected(false);
    try {
      if (password !== undefined) {
        const current = () => turn === operation.current && !document.hidden;
        const sameOwner = await confirmOwnerPassword(supabase.auth, owner, password, current);
        if (!current()) return;
        if (!sameOwner) { setPasswordRejected(true); setStatus("signIn"); return; }
      }
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (turn !== operation.current) return;
      if (identityError || identity.user?.id !== owner) throw Error();
      if (draft) {
        const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: draft.id, code });
        if (turn !== operation.current) return;
        if (error) throw Error();
        setDraft(undefined);
        setKeyVisible(false);
        onVerifiedOwner(owner);
        setStatus("verified");
      } else {
        const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors();
        if (turn !== operation.current) return;
        if (factorError) throw Error();
        const verified = factors.totp.filter(factor => factor.status === "verified");
        if (verified.length) {
          onVerifiedOwner(verified.length === 1 ? owner : undefined);
          setStatus(verified.length === 1 ? "existing" : "multiple");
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
      if (turn === operation.current) {
        if (password !== undefined) { setPasswordRejected(true); setStatus("signIn"); }
        else setStatus("error");
      }
    } finally {
      pending.current = false;
      setBusy(false);
      setCode("");
    }
  }

  return <div className="space-y-3">
    {!draft && status !== "verified" && status !== "existing" && status !== "multiple" && status !== "signIn" &&
      <Button type="button" variant="outline" disabled={busy} onClick={() => void act()}>{t[0]}</Button>}
    {draft && <form className="space-y-3" onSubmit={event => { event.preventDefault(); void act(); }}>
      <p className="text-sm">{t[1]}</p>
      {draft.qr && <img src={draft.qr} alt="" width={240} height={240} className="max-w-full rounded-md" />}
      <Button type="button" variant="outline" aria-expanded={keyVisible} onClick={() => setKeyVisible(!keyVisible)}>{t[keyVisible ? 3 : 2]}</Button>
      {keyVisible && <p className="select-text break-all font-mono">{draft.key}</p>}
      <label className="block text-sm" htmlFor={codeId}>{t[4]}</label>
      <Input id={codeId} type="password" inputMode="numeric" autoComplete="off" maxLength={6}
        disabled={busy} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
      <p className="text-sm text-muted-foreground">{t[10]}</p>
      <Button type="submit" disabled={busy || code.length !== 6}>{t[5]}</Button>
    </form>}
    {status && status !== "signIn" && <p role={status === "error" || status === "multiple" ? "alert" : "status"}>{status === "multiple"
      ? L("More than one authenticator is verified. Don’t remove any; request support before continuing.", "Hay más de un autenticador verificado. No elimines ninguno; solicita ayuda antes de continuar.", "Há mais de um autenticador verificado. Não remova nenhum; solicite ajuda antes de continuar.")
      : t[status === "error" ? 7 : status === "verified" ? 6 : 8]}</p>}
    {status === "signIn" && <form className="space-y-3" onSubmit={event => {
      event.preventDefault();
      if (pending.current || document.hidden) return;
      const form = event.currentTarget;
      const password = new FormData(form).get("account-password");
      form.reset();
      if (typeof password === "string" && password) void act(password);
    }}>
      <p className="text-sm">{L("Confirm your current Prayer & Fire password for this account. This is not your six-digit PIN.", "Confirma la contraseña actual de esta cuenta de Prayer & Fire. No es tu PIN de seis dígitos.", "Confirme a senha atual desta conta do Prayer & Fire. Ela não é o PIN de seis dígitos.")}</p>
      {passwordRejected && <p role="alert">{L("Could not confirm your password. Check your connection and try again.", "No pude confirmar tu contraseña. Comprueba tu conexión e inténtalo de nuevo.", "Não foi possível confirmar a senha. Verifique a conexão e tente novamente.")}</p>}
      <label className="block text-sm" htmlFor={`${codeId}-password`}>{L("Account password", "Contraseña de la cuenta", "Senha da conta")}</label>
      <Input id={`${codeId}-password`} name="account-password" type="password" autoComplete="current-password" required disabled={busy} />
      <Button type="submit" disabled={busy}>{L("Confirm password", "Confirmar contraseña", "Confirmar senha")}</Button>
      <a className="block text-sm font-semibold underline" href={PASSWORD_RECOVERY_URL} target="_blank" rel="noopener noreferrer">
        {L("Recover password", "Recuperar contraseña", "Recuperar senha")}
      </a>
    </form>}
  </div>;
}
