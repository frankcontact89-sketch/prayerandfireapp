import { AUTH_ORIGIN, AUTH_PUBLISHABLE_KEY } from "./recovery-config.mjs";

const official = "https://prayerandfire.org";
const recoveryUrl = official + "/reset-password/";
const expectedAuth = "https://xikmhnulxksadgvzajdk.supabase.co";
const $ = id => document.getElementById(id);
const words = {
  en: ["Password recovery", "Enter the email you use to sign in to Prayer & Fire.", "Sign-in email", "Send recovery link", "Check your inbox and spam folder. If an account matches, we’ll send you a secure link.", "Confirm this link to set a new password.", "Continue securely", "Set new password", "Account: ", "New password", "Confirm new password", "Update password", "The passwords do not match.", "Use at least 8 characters and no more than 72 bytes.", "This link is invalid, expired or already used. Request a new link.", "We couldn’t connect. Try again in a moment.", "We couldn’t update the password. Check the password requirements and try again, or request a new link.", "Your password was updated. Return to Prayer & Fire and sign in with your new password.", "Request a new link", "Recovery is not available here. Open prayerandfire.org directly.", "Please wait before requesting another link."],
  es: ["Recuperar contraseña", "Escribe el correo con el que entras a Prayer & Fire.", "Correo de inicio de sesión", "Enviar enlace de recuperación", "Revisa tu bandeja y el correo no deseado. Si existe una cuenta con ese correo, te enviaremos un enlace seguro.", "Confirma este enlace para establecer una nueva contraseña.", "Continuar de forma segura", "Establecer nueva contraseña", "Cuenta: ", "Nueva contraseña", "Confirmar nueva contraseña", "Actualizar contraseña", "Las contraseñas no coinciden.", "Usa al menos 8 caracteres y no más de 72 bytes.", "El enlace es inválido, venció o ya se usó. Solicita uno nuevo.", "No pudimos conectarnos. Inténtalo de nuevo en un momento.", "No se pudo actualizar la contraseña. Revisa los requisitos e inténtalo de nuevo, o solicita otro enlace.", "Contraseña actualizada. Vuelve a Prayer & Fire e inicia sesión con la nueva contraseña.", "Solicitar otro enlace", "La recuperación no está disponible aquí. Abre prayerandfire.org directamente.", "Espera antes de solicitar otro enlace."],
  pt: ["Recuperar senha", "Digite o e-mail que você usa para entrar no Prayer & Fire.", "E-mail de acesso", "Enviar link de recuperação", "Confira a caixa de entrada e o spam. Se houver uma conta com esse e-mail, enviaremos um link seguro.", "Confirme este link para escolher uma nova senha.", "Continuar com segurança", "Definir nova senha", "Conta: ", "Nova senha", "Confirmar nova senha", "Atualizar senha", "As senhas não coincidem.", "Use pelo menos 8 caracteres e no máximo 72 bytes.", "O link é inválido, expirou ou já foi usado. Solicite um novo.", "Não foi possível conectar. Tente novamente em instantes.", "Não foi possível atualizar a senha. Confira os requisitos e tente novamente ou solicite outro link.", "Senha atualizada. Volte ao Prayer & Fire e entre com sua nova senha.", "Solicitar outro link", "A recuperação não está disponível aqui. Abra prayerandfire.org diretamente.", "Aguarde antes de solicitar outro link."],
};
const lang = navigator.language.split("-")[0];
const t = words[lang] ?? words.en;
document.documentElement.lang = words[lang] ? lang : "en";
for (const [id, i] of Object.entries({heading:0, "email-label":2, send:3, verify:6, "password-label":9, "confirm-label":10, save:11, again:18})) $(id).textContent = t[i];

let busy = false;
let recoverySession = "";
let hash = "";
const readLink = () => {
  const hadInput = !!(location.search || location.hash);
  const params = new URLSearchParams(location.hash.slice(1));
  const candidate = params.get("token_hash") ?? "";
  const valid = !location.search && params.getAll("token_hash").length === 1 && [...params].length === 1 &&
    /^[A-Za-z0-9_-]{32,256}$/.test(candidate);
  // Remove fragment tokens before any network calls. They are never persisted.
  if (hadInput) history.replaceState(null, "", location.pathname);
  return {hadInput, token:valid ? candidate : ""};
};
const incoming = readLink();

const say = i => { $("status").textContent = t[i] ?? ""; };
const show = (stage, description = "") => {
  $("request").hidden = stage !== "request";
  $("verify").hidden = stage !== "verify";
  $("reset").hidden = stage !== "reset";
  $("again").hidden = stage !== "invalid" && stage !== "reset";
  $("description").textContent = description;
  $("heading").textContent = stage === "reset" ? t[7] : t[0];
};
const run = async (button, action) => {
  if (busy) return;
  busy = true;
  button.disabled = true;
  say(-1);
  try { await action(); }
  catch { say(15); }
  finally { busy = false; button.disabled = false; }
};
const api = (path, method, body, token) => fetch(expectedAuth + "/auth/v1/" + path, {
  method, mode:"cors", credentials:"omit", cache:"no-store", redirect:"error",
  referrerPolicy:"no-referrer", signal:AbortSignal.timeout(12000),
  headers: {apikey:AUTH_PUBLISHABLE_KEY, "Content-Type":"application/json", ...(token ? {Authorization:"Bearer " + token} : {})},
  ...(body === undefined ? {} : {body:JSON.stringify(body)}),
});
const release = () => {
  const token = recoverySession;
  recoverySession = "";
  // Only this temporary recovery session, never a global sign-out.
  if (token) void api("logout?scope=local", "POST", undefined, token).catch(() => {});
};
const invalid = () => { hash = ""; release(); show("invalid"); say(14); };
const request = () => { hash = ""; release(); show("request", t[1]); };

if (location.origin !== official || location.pathname !== "/reset-password/" ||
    window.top !== window.self || AUTH_ORIGIN !== expectedAuth || !AUTH_PUBLISHABLE_KEY) {
  hash = "";
  show("invalid");
  $("again").hidden = true;
  say(19);
} else {
  const showLink = ({hadInput, token}) => {
    if (!hadInput) return request();
    if (!token) return invalid();
    release();
    hash = token;
    say(-1);
    show("verify", t[5]);
  };
  showLink(incoming);
  window.addEventListener("hashchange", () => {
    const link = readLink();
    if (!busy) showLink(link);
  });

  $("again").onclick = () => { if (!busy) { say(-1); request(); } };
  $("request").onsubmit = event => {
    event.preventDefault();
    void run($("send"), async () => {
      const email = $("email").value.trim().toLowerCase();
      const response = await api("recover?redirect_to=" + encodeURIComponent(recoveryUrl), "POST", {email});
      if (response.ok) say(4);
      else say(response.status === 429 ? 20 : 15);
    });
  };
  $("verify").onclick = () => void run($("verify"), async () => {
    if (!hash) return invalid();
    const response = await api("verify", "POST", {type:"recovery", token_hash:hash});
    if (response.status >= 500 || response.status === 429) return say(15);
    if (!response.ok) return invalid();
    const data = await response.json();
    const email = data?.user?.email;
    if (typeof data?.access_token !== "string" || typeof email !== "string" || !email.includes("@")) return invalid();
    recoverySession = data.access_token;
    hash = "";
    const at = email.lastIndexOf("@");
    show("reset", t[8] + email.slice(0, 1) + "•••" + email.slice(at));
    $("password").focus();
  });
  $("reset").onsubmit = event => {
    event.preventDefault();
    void run($("save"), async () => {
      if (!recoverySession) return invalid();
      const password = $("password").value;
      if (password !== $("confirm").value) return say(12);
      if (password.length < 8 || new TextEncoder().encode(password).length > 72) return say(13);
      const response = await api("user", "PUT", {password}, recoverySession);
      if ([401,403,404].includes(response.status)) return invalid();
      if (!response.ok) return say(16);
      $("reset").reset();
      show("done");
      say(17);
      release();
    });
  };
  // Returning to a cached copy must not restore an already used form or password.
  window.addEventListener("pagehide", event => {
    $("reset").reset();
    if (event.persisted) invalid();
  });
}
