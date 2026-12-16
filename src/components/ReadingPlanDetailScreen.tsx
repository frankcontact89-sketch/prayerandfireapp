import React, { useEffect, useRef, useState } from "react";
import { CalendarDays, Check, Play } from "lucide-react";
import { SimpleScreen } from "./SimpleScreen";
import { supabase } from "@/integrations/supabase/client";
import { L, pick } from "./content/lang";
import { useToast } from "@/hooks/use-toast";
import { localizeBibleRefs, localizeDayLabel } from "@/lib/localize-bible-refs";
import { ContentActions } from "./content/ContentActions";

interface Props {
  planId: string;
  onBack: () => void;
  language: string;
}

export function ReadingPlanDetailScreen({ planId, onBack, language }: Props) {
  const [plan, setPlan] = useState<any | null>(null);
  const [days, setDays] = useState<any[]>([]);
  const [done, setDone] = useState<Set<number>>(new Set());
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [pendingDay, setPendingDay] = useState<number | null>(null);
  const operation = useRef<AbortController | null>(null);
  const screenScope = useRef(0);
  const { toast } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const scope = ++screenScope.current;
    const active = () => screenScope.current === scope;
    setPlan(null); setDays([]); setUserId(null); setDone(new Set());
    setLoading(true); setLoadError(false); setPendingDay(null);
    const timer = setTimeout(() => controller.abort(), 8000);
    void (async () => {
      try {
        const [{data:p,error:planError},{data:d,error:daysError},{data:u,error:authError}] = await Promise.all([
          supabase.from("reading_plans").select("*").eq("id", planId).eq("is_published",true).abortSignal(signal).maybeSingle(),
          supabase.from("reading_plan_days").select("*").eq("plan_id", planId).order("day_number").abortSignal(signal),
          supabase.auth.getUser(),
        ]);
        if (!active()) return;
        if (planError || daysError || authError) throw new Error("reading_plan_unavailable");
        setPlan(p);
        setDays(d || []);
        const uid = u.user?.id || null;
        if (!uid || !p) return;
        const { data, error } = await supabase.from("reading_plan_progress").select("day_number")
          .eq("plan_id", planId).eq("user_id", uid).abortSignal(signal);
        if (!active()) return;
        if (error) throw new Error("reading_progress_unavailable");
        setUserId(uid);
        setDone(new Set((data || []).map(x => x.day_number)));
      } catch { if (active()) setLoadError(true); }
      finally { clearTimeout(timer); if (active()) setLoading(false); }
    })();
    return () => {
      screenScope.current += 1;
      operation.current?.abort(); operation.current = null;
      clearTimeout(timer); controller.abort();
    };
  }, [planId, retry]);

  const toggleDay = async (day: number) => {
    if (!userId || operation.current || !days.some(d => d.day_number === day)) return;
    const controller = new AbortController();
    operation.current = controller;
    const timer = setTimeout(() => controller.abort(), 8000);
    const requestScope = screenScope.current;
    const remove = done.has(day);
    setPendingDay(day);
    try {
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if (authError || user?.id !== userId || controller.signal.aborted) throw new Error("reading_scope_changed");
      const result = remove
        ? await supabase.from("reading_plan_progress").delete()
          .eq("user_id", userId).eq("plan_id", planId).eq("day_number", day)
          .select("day_number").abortSignal(controller.signal).maybeSingle()
        : await supabase.from("reading_plan_progress").insert({user_id:userId,plan_id:planId,day_number:day})
          .select("day_number").abortSignal(controller.signal).maybeSingle();
      if (screenScope.current !== requestScope) return;
      if (result.error || result.data?.day_number !== day) throw new Error("reading_progress_unconfirmed");
      setDone(previous => { const next = new Set(previous); if (remove) next.delete(day); else next.add(day); return next; });
    } catch {
      if (screenScope.current === requestScope) toast({
        title: L(language, "Could not update your reading progress.", "No se pudo actualizar tu progreso de lectura.", "Não foi possível atualizar seu progresso de leitura."),
        variant:"destructive",
      });
    } finally {
      clearTimeout(timer);
      if (operation.current === controller) { operation.current = null; setPendingDay(null); }
    }
  };

  if (loading || loadError || !plan) {
    const title = L(language,"Reading Plan","Plan de lectura","Plano de leitura");
    return <SimpleScreen title={title} icon={<CalendarDays className="w-6 h-6" />} onBack={onBack}>
      <div role={loadError ? "alert" : "status"} className="space-y-3 py-8 text-center">
        <p>{loading ? L(language,"Loading reading plan…","Cargando plan de lectura…","Carregando plano de leitura…") :
          loadError ? L(language,"Could not load the plan.","No se pudo cargar el plan.","Não foi possível carregar o plano.") :
          L(language,"This plan is not available.","Este plan no está disponible.","Este plano não está disponível.")}</p>
        {loadError && <button className="min-h-11 rounded-lg border border-border px-4" onClick={() => setRetry(n => n + 1)}>
          {L(language,"Try again","Intentar de nuevo","Tentar novamente")}
        </button>}
      </div>
    </SimpleScreen>;
  }

  const total = plan.duration_days || days.length;
  const completed = done.size;
  const pct = total ? Math.round((completed / total) * 100) : 0;
  const nextDay = days.find((d) => !done.has(d.day_number));

  const scrollToNext = () => {
    if (!nextDay) return;
    const el = document.getElementById(`plan-day-${nextDay.day_number}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <SimpleScreen
      title={pick(plan, "title", language)}
      icon={<CalendarDays className="w-6 h-6" />}
      onBack={onBack}
      subtitle={pick(plan, "description", language)}
    >
      <div className="mb-4 rounded-2xl border border-[#E5BB70]/20 bg-zinc-950/70 p-4">
        <div className="flex items-center justify-between text-sm text-zinc-300 mb-2">
          <span>{completed}/{total} {L(language, "days completed", "días completados", "dias concluídos")}</span>
          <span className="text-[#E5BB70] font-bold">{pct}%</span>
        </div>
        <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
          <div className="h-full bg-[#5C061F]" style={{ width: `${pct}%` }} />
        </div>
        {nextDay && (
          <button
            onClick={scrollToNext}
            className="mt-3 w-full flex items-center justify-center gap-2 rounded-xl bg-[#5C061F] text-[#FFE6BF] font-bold py-2.5"
          >
            <Play className="w-4 h-4" />
            {L(language, "Continue reading", "Continuar lectura", "Continuar leitura")} · {localizeDayLabel(nextDay.day_number, language)}
          </button>
        )}
      </div>

      <div className="space-y-2">
        {days.map((d) => {
          const isDone = done.has(d.day_number);
          const dayTitle = pick(d, "title", language);
          return (
            <div
              key={d.id}
              id={`plan-day-${d.day_number}`}
              className={`rounded-xl border p-3 ${
                isDone ? "border-[#E5BB70]/40 bg-[#5C061F]/20" : "border-zinc-800 bg-zinc-950/50"
              }`}
            >
              <div className="flex items-start gap-3">
                <button
                  onClick={() => toggleDay(d.day_number)}
                  aria-label={`${isDone
                    ? L(language,"Unmark completed day","Desmarcar día completado","Desmarcar dia concluído")
                    : L(language,"Mark day complete","Marcar día como completado","Marcar dia como concluído")}: ${localizeDayLabel(d.day_number, language)}`}
                  aria-pressed={isDone}
                  aria-busy={pendingDay===d.day_number}
                  disabled={pendingDay!==null || !userId}
                  className={`w-11 h-11 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                    isDone
                      ? "bg-[#5C061F] border-[#E5BB70] text-[#FFE6BF]"
                      : "border-zinc-600"
                  }`}
                >
                  {isDone && <Check className="w-4 h-4" />}
                </button>
                <div className="flex-1">
                  <div className="text-xs uppercase tracking-wider text-[#E5BB70] font-bold">
                    {localizeDayLabel(d.day_number, language)}
                  </div>
                  {dayTitle && <div className="font-semibold text-white">{dayTitle}</div>}
                  <div className="text-sm text-zinc-300 mt-1">
                    {(d.passages || []).map((p: string) => localizeBibleRefs(p, language)).join(" · ")}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <ContentActions
        itemType="reading_plan"
        itemId={plan.id}
        title={pick(plan, "title", language)}
        language={language}
      />
    </SimpleScreen>
  );
}