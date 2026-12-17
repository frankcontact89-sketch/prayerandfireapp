import { Circle, ArrowLeft } from "lucide-react";

import { L } from "./content/lang";

interface ProductionChecklistProps {
  language?: string;
  onBack: () => void;
}

const checklist = [
  ["Accounts and access", "Cuentas y acceso", "Contas e acesso", [
    ["Sign-in and invitation acceptance", "Inicio de sesión y aceptación de invitaciones", "Login e aceitação de convites"],
    ["Language and session continuity (EN, ES, PT)", "Idioma y continuidad de sesión (EN, ES, PT)", "Idioma e continuidade da sessão (EN, ES, PT)"],
  ]],
  ["Community and prayer", "Community y oración", "Community e oração", [
    ["Private group access and moderation permissions", "Acceso a grupos privados y permisos de moderación", "Acesso a grupos privados e permissões de moderação"],
    ["Audio and notifications with the iPhone locked", "Audio y notificaciones con el iPhone bloqueado", "Áudio e notificações com o iPhone bloqueado"],
  ]],
  ["ABBA Academy", "ABBA Academy", "ABBA Academy", [
    ["Enrollment, authorized lesson access and progress", "Matrícula, acceso autorizado a lecciones y progreso", "Matrícula, acesso autorizado às aulas e progresso"],
  ]],
  ["Administration", "Administración", "Administração", [
    ["Six-digit PIN, recovery and trusted iPhone", "PIN de seis dígitos, recuperación y reconocimiento del iPhone", "PIN de seis dígitos, recuperação e reconhecimento do iPhone"],
    ["Server-side access controls", "Controles de acceso del servidor", "Controles de acesso no servidor"],
  ]],
] as const;

export function ProductionChecklist({ onBack, language = "en" }: ProductionChecklistProps) {
  const label = (en: string, es: string, pt: string) => L(language, en, es, pt);
  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <button
        onClick={onBack}
        className="flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors mb-4"
      >
        <ArrowLeft className="w-5 h-5" />
        <span>{label("Back", "Volver", "Voltar")}</span>
      </button>

      <div className="text-center mb-8">
        <h1 className="text-2xl font-bold text-foreground mb-2">
          {label("Release checklist", "Lista de revisión", "Lista de revisão")}
        </h1>
        <p className="text-sm text-muted-foreground mb-4">
          {label("Reference only. This list does not report test results or App Store readiness.", "Solo como referencia. Esta lista no muestra resultados de pruebas ni indica que la app esté lista para App Store.", "Apenas para referência. Esta lista não informa os resultados dos testes nem indica que o app está pronto para a App Store.")}
        </p>
      </div>

      <div className="space-y-6">
        {checklist.map(([en, es, pt, items]) => (
          <div key={en} className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-secondary/50 border-b border-border">
              <h2 className="font-semibold text-foreground">{label(en, es, pt)}</h2>
            </div>
            <ul className="divide-y divide-border">
              {items.map(([english, spanish, portuguese]) => (
                <li key={english} className="px-4 py-3 flex items-start gap-3">
                  <Circle className="w-3 h-3 text-muted-foreground shrink-0 mt-1" aria-hidden="true" />
                  <span className="text-foreground">{label(english, spanish, portuguese)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
