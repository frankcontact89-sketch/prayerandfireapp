import {useNavigate} from "react-router-dom";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { PullRefreshIndicator } from "@/components/PullRefreshIndicator";
import { AdminRefreshContext, type AdminRefresh } from "./admin/adminRefresh";
import React, { useCallback, useRef, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminLinks } from "./admin/AdminLinks";
import { AdminBranding } from "./admin/AdminBranding";
import { AdminEvents } from "./admin/AdminEvents";
import { AdminNotifications } from "./admin/AdminNotifications";
import { AdminCourses } from "./admin/AdminCourses";
import { AdminContent } from "./admin/AdminContent";
import { AdminVerses } from "./admin/AdminVerses";
import { AdminSolas } from "./admin/AdminSolas";
import { AdminGreekWords } from "./admin/AdminGreekWords";
import { AdminDevotionals } from "./admin/AdminDevotionals";
import { AdminReadingPlans } from "./admin/AdminReadingPlans";
import { AdminLibrary } from "./admin/AdminLibrary";
import { ProductionChecklist } from "./ProductionChecklist";
import { Shield, ArrowLeft, Lock, ClipboardCheck } from "lucide-react";
import { Button } from "./ui/button";
import { useAppLanguage } from "@/lib/app-language";
import { L } from "./content/lang";

interface AdminPanelProps {
  t: (key: string) => string;
  onBack: () => void;
  isAdmin: boolean;
  loading: boolean;
}

export function AdminPanel({ t, onBack, isAdmin, loading }: AdminPanelProps) {
  const { language } = useAppLanguage();
  const navigate=useNavigate();
  const label = (en: string, es: string, pt: string) => L(language, en, es, pt);
  const [showChecklist, setShowChecklist] = useState(false);

  const activeRefresh = useRef<AdminRefresh | null>(null);
  const [hasRefresh, setHasRefresh] = useState(false);
  const register = useCallback((refresh: AdminRefresh) => {
    activeRefresh.current = refresh;
    setHasRefresh(true);
    return () => {
      if (activeRefresh.current === refresh) {
        activeRefresh.current = null;
        setHasRefresh(false);
      }
    };
  }, []);
  const { bind, refreshing, pull } = usePullToRefresh(
    async () => { await activeRefresh.current?.(); },
    isAdmin && !loading && !showChecklist && hasRefresh,
  );

  if (loading || !isAdmin) {
    return (
      <div className="mx-auto max-w-md p-6 space-y-5">
        <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-[#DBB375]">
          <ArrowLeft className="h-5 w-5" /> {t("back")}
        </button>
        <div className="rounded-2xl border border-[#DBB375]/20 bg-[#190E16] p-6 text-center">
          <Lock className="mx-auto mb-3 h-7 w-7 text-[#DBB375]" />
          <h1 className="text-lg font-semibold text-white">{loading ? label("Checking administrator access…", "Comprobando el acceso de administrador…", "Verificando o acesso de administrador…") : label("Administrator access required", "Se requiere acceso de administrador", "É necessário ter acesso de administrador")}</h1>
          <p className="mt-2 text-sm text-zinc-400">{loading ? label("Verifying your account permissions.", "Verificando los permisos de tu cuenta.", "Verificando as permissões da sua conta.") : label("Your account does not have permission to access this panel.", "Tu cuenta no tiene permiso para acceder a este panel.", "Sua conta não tem permissão para acessar este painel.")}</p>
        </div>
      </div>
    );
  }

  if (showChecklist) {
    return <ProductionChecklist language={language} onBack={() => setShowChecklist(false)} />;
  }

  return (
    <AdminRefreshContext.Provider value={register}>
    <div {...bind} className="relative min-h-full">
      <PullRefreshIndicator refreshing={refreshing} pull={pull} />
      <div className="max-w-6xl mx-auto px-4 py-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 max-w-full items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={onBack}
            aria-label={t("back")}
            className="size-11 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="flex min-w-0 items-center gap-2">
            <Shield className="size-5 shrink-0 text-primary" />
            <h1 className="text-xl sm:text-2xl font-extrabold text-foreground break-words">
              {t("adminPanel")}
            </h1>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowChecklist(true)}
          className="shrink-0 flex items-center gap-1.5 px-2.5 text-xs"
        >
          <ClipboardCheck className="w-4 h-4" />
          {label("Checklist", "Lista de revisión", "Lista de revisão")}
        </Button>
      </div>

      <Button variant="outline" type="button" onClick={()=>navigate("/community",{state:{openAdministrativeDirectory:true}})}>
        {label("Community users", "Usuarios de Community", "Usuários da Comunidade")}
      </Button>

      <Tabs defaultValue="branding" className="w-full">
        <div className="w-full">
          <TabsList className="grid h-auto w-full grid-cols-3 gap-1.5 rounded-2xl bg-muted dark:bg-[#170D14] p-2 sm:grid-cols-4">
            <TabsTrigger value="branding" className="min-h-11 rounded-xl px-1.5 py-2 text-center text-xs text-foreground dark:text-zinc-300 data-[state=active]:bg-[#5C061F] data-[state=active]:text-[#F3D5A3]">{label("Logo", "Logotipo", "Logotipo")}</TabsTrigger>
            <TabsTrigger value="links" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Links", "Enlaces", "Links")}</TabsTrigger>
            <TabsTrigger value="events" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Events", "Eventos", "Eventos")}</TabsTrigger>
            <TabsTrigger value="courses" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Courses", "Cursos", "Cursos")}</TabsTrigger>
            <TabsTrigger value="content" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Content", "Contenido", "Conteúdo")}</TabsTrigger>
            <TabsTrigger value="verses" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Verses", "Versículos", "Versículos")}</TabsTrigger>
            <TabsTrigger value="devotionals" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Devotionals", "Devocionales", "Devocionais")}</TabsTrigger>
            <TabsTrigger value="plans" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Reading Plans", "Planes de lectura", "Planos de leitura")}</TabsTrigger>
            <TabsTrigger value="library" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Library", "Biblioteca", "Biblioteca")}</TabsTrigger>
            <TabsTrigger value="solas" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Solas", "Solas", "Solas")}</TabsTrigger>
            <TabsTrigger value="greek" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Greek", "Griego", "Grego")}</TabsTrigger>
            <TabsTrigger value="notifications" className="min-h-11 whitespace-normal break-words rounded-xl px-1.5 py-2 text-center text-xs leading-tight text-foreground dark:text-zinc-300 data-[state=active]:bg-[#681B3D] data-[state=active]:text-[#F3D5A3] data-[state=active]:shadow-sm">{label("Notifications", "Notificaciones", "Notificações")}</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="branding" className="mt-6"><AdminBranding /></TabsContent>
        <TabsContent value="links" className="mt-6">
          <AdminLinks t={t} />
        </TabsContent>

        <TabsContent value="events" className="mt-6">
          <AdminEvents />
        </TabsContent>

        <TabsContent value="courses" className="mt-6">
          <AdminCourses t={label} />
        </TabsContent>

        <TabsContent value="content" className="mt-6">
          <AdminContent t={label} />
        </TabsContent>

        <TabsContent value="verses" className="mt-6">
          <AdminVerses t={label} />
        </TabsContent>

        <TabsContent value="devotionals" className="mt-6">
          <AdminDevotionals />
        </TabsContent>

        <TabsContent value="plans" className="mt-6">
          <AdminReadingPlans />
        </TabsContent>

        <TabsContent value="library" className="mt-6">
          <AdminLibrary />
        </TabsContent>

        <TabsContent value="solas" className="mt-6">
          <AdminSolas />
        </TabsContent>

        <TabsContent value="greek" className="mt-6">
          <AdminGreekWords />
        </TabsContent>

        <TabsContent value="notifications" className="mt-6">
          <AdminNotifications />
        </TabsContent>
      </Tabs>
      </div>
    </div>
    </AdminRefreshContext.Provider>
  );
}
