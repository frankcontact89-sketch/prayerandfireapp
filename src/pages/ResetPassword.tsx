import { Button } from "@/components/ui/button";
import { PASSWORD_RECOVERY_URL } from "@/lib/password-recovery";
import { useAppLanguage } from "@/lib/app-language";

export default function ResetPassword() {
  const {language} = useAppLanguage();
  const t = (en: string, es: string, pt: string) => language === "es" ? es : language === "pt" ? pt : en;
  return <main className="grid min-h-dvh place-content-center gap-4 bg-background p-6 text-center">
    <h1 className="text-2xl font-bold">{t("Reset password", "Restablecer contraseña", "Redefinir senha")}</h1>
    <p>{t("Request a new recovery link on prayerandfire.org.", "Solicita un nuevo enlace de recuperación en prayerandfire.org.", "Solicite um novo link de recuperação em prayerandfire.org.")}</p>
    <Button asChild><a href={PASSWORD_RECOVERY_URL} target="_blank" rel="noopener noreferrer">{t("Open secure recovery", "Abrir recuperación segura", "Abrir recuperação segura")}</a></Button>
  </main>;
}
