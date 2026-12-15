import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { ThemeProvider } from "next-themes";
import { supabase } from "@/integrations/supabase/client";
import { AppLanguageProvider, useAppLanguage } from "@/lib/app-language";
import { withAuthDeadline } from "@/lib/auth-connection";
import { getPrayersPolicy, PRAYERS_INTERNAL_MARKER, PRAYERS_NAME } from "@/lib/prayers-internal";
import VoiceRoom from "@/components/community/VoiceRoom";

export default function PrayersInternal() {
  return <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
    <AppLanguageProvider><PrivateAudioTest /></AppLanguageProvider>
  </ThemeProvider>;
}

function PrivateAudioTest() {
  const prayersPolicy = getPrayersPolicy();
  const { language, setLanguage } = useAppLanguage();
  const t = (en: string, es: string, pt: string) => language === "es" ? es : language === "pt" ? pt : en;
  const [session, setSession] = useState<Session | null>();
  const [access, setAccess] = useState<{ owner: string; room: string }>();
  const [state, setState] = useState<"busy" | "error" | "ready">("ready");
  const [retry, setRetry] = useState(0);
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const channelClosed = useRef<Promise<unknown>>(Promise.resolve());
  const owner = session?.user.id;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, current) => setSession(current));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let active = true;
    prayersPolicy.reset();
    setAccess(undefined);
    setOpen(false);
    setMinimized(false);
    if (!owner) { setState("ready"); return; }
    setState("busy");
    void withAuthDeadline((async () => {
      const { data: identity, error } = await supabase.auth.getUser();
      if (!active || error || identity.user?.id !== owner || !await prayersPolicy.verifyOwner(owner)) throw Error();
      const { data: groups, error: groupError } = await supabase.from("community_groups").select("id,name").eq("name", PRAYERS_NAME);
      if (!active || groupError || groups?.length !== 1 || !await prayersPolicy.verifyRoom(groups[0].id)) throw Error();
      const room = groups[0].id;
      const { data: members, error: memberError } = await supabase.from("community_group_members").select("user_id").eq("group_id", room);
      if (!active || memberError || !members || !await prayersPolicy.verifyRoster(members.map(row => row.user_id))) throw Error();
      return { owner, room };
    })()).then(verified => {
      if (active) { setAccess(verified); setState("ready"); }
    }, () => { if (active) { active = false; prayersPolicy.reset(); setState("error"); } });
    return () => { active = false; };
  }, [owner, retry]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setState("busy");
    try {
      const result = await withAuthDeadline(supabase.auth.signInWithPassword({
        email: String(data.get("email") ?? "").trim().toLowerCase(),
        password: String(data.get("password") ?? ""),
      }));
      if (result.error || !result.data.session) throw Error();
      form.reset();
    } catch { setState("error"); }
  }

  const authorized = access && owner === access.owner;
  return <main className="mx-auto h-dvh max-w-lg space-y-7 overflow-y-auto bg-background px-6 pb-24 text-foreground" style={{ paddingTop: "max(2rem, env(safe-area-inset-top))" }}>
    <span hidden>{PRAYERS_INTERNAL_MARKER}</span>
    <header className="flex items-center gap-3">
      <img src="/prayer-fire-official-logo.webp" alt="" className="size-12 rounded-full" />
      <div><h1 className="text-lg font-semibold">Prayer &amp; Fire Global</h1>
      <p className="text-sm text-muted-foreground">{t("Private audio test", "Prueba privada de audio", "Teste privado de áudio")}</p></div>
    </header>
    <label className="block text-sm">{t("Interface language", "Idioma de la interfaz", "Idioma da interface")}{" "}
      <select className="rounded-md border bg-background p-2" value={language} onChange={e => setLanguage(e.target.value)}>
        <option value="en">English</option><option value="es">Español</option><option value="pt">Português</option>
      </select>
    </label>
    {session === undefined && <p role="status">{t("Checking session…", "Verificando sesión…", "Verificando sessão…")}</p>}
    {session === null && <form className="grid gap-3" onSubmit={signIn}>
      <label>{t("Email", "Correo", "E-mail")}<input required name="email" type="email" autoComplete="username" className="block w-full rounded-md border bg-background p-3" /></label>
      <label>{t("Password", "Contraseña", "Senha")}<input required name="password" type="password" autoComplete="current-password" className="block w-full rounded-md border bg-background p-3" /></label>
      <button disabled={state === "busy"} className="rounded-md bg-[#5C061F] p-3 text-white">{t("Sign in", "Iniciar sesión", "Entrar")}</button>
    </form>}
    {session && !authorized && state === "busy" && <p role="status">{t("Checking private access…", "Verificando acceso privado…", "Verificando acesso privado…")}</p>}
    {state === "error" && <div role="alert" className="space-y-2">
      <p>{t("Could not verify the authorized account and room. Check your connection and try again.", "No se pudo verificar la cuenta y sala autorizadas. Revisa la conexión e inténtalo de nuevo.", "Não foi possível verificar a conta e a sala autorizadas. Verifique a conexão e tente novamente.")}</p>
      {session && <button className="rounded border p-2" onClick={() => setRetry(value => value + 1)}>{t("Retry", "Reintentar", "Tentar novamente")}</button>}
    </div>}
    {authorized && <section className="space-y-4 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">{PRAYERS_NAME}</h2>
      <p className="text-sm">{t("Use the same Wi-Fi network as Aline. This room opens muted and without sending notifications.", "Usa la misma red Wi‑Fi que Aline. La sala se abre con el micrófono silenciado y sin enviar avisos.", "Use a mesma rede Wi-Fi que Aline. A sala abre com o microfone silenciado e sem notificações.")}</p>
      <button className="rounded-md bg-[#5C061F] px-4 py-3 text-white" onClick={() => { setOpen(true); setMinimized(false); }}>
        {open ? t("Return to call", "Volver a la llamada", "Voltar à chamada") : t("Open without notifying", "Abrir sin avisar", "Abrir sem avisar")}
      </button>
    </section>}
    {session && !open && <button className="rounded border p-2" onClick={() => void supabase.auth.signOut({ scope: "local" })}>{t("Sign out", "Cerrar sesión", "Sair")}</button>}
    {authorized && open && <VoiceRoom groupId={access.room} name={PRAYERS_NAME} userId={access.owner} userName="Francisco" language={language}
      notifyOnStart={false} minimized={minimized} channelClosed={channelClosed} onMinimize={() => setMinimized(true)}
      onRestore={() => setMinimized(false)} onClose={() => { setOpen(false); setMinimized(false); }} />}
  </main>;
}
