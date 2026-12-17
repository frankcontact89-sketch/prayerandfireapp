import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { PullRefreshIndicator } from "@/components/PullRefreshIndicator";
import React, { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { Library as LibraryIcon, ChevronRight, Landmark, GraduationCap } from "lucide-react";
import { SimpleScreen } from "./SimpleScreen";
import { supabase } from "@/integrations/supabase/client";
import { L, pick } from "./content/lang";
import { loadAcademyAccess, completeAcademyLesson, getAcademyLessonContent, saveAcademyPlaybackPosition, type AcademyLessonContent } from "@/lib/abbaAcademyBridge";
import { academyCompletionPercent, type AcademyAccess } from "@/lib/abbaAcademy";

const CATEGORY_LABELS: Record<string, [string, string, string]> = {
  bible_studies: ["Bible Studies", "Estudios Bíblicos", "Estudos Bíblicos"],
  doctrine: ["Doctrine", "Doctrina", "Doutrina"],
  christology: ["Christology", "Cristología", "Cristologia"],
  pneumatology: ["Pneumatology", "Pneumatología", "Pneumatologia"],
  soteriology: ["Soteriology", "Soteriología", "Soteriologia"],
  hermeneutics: ["Hermeneutics", "Hermenéutica", "Hermenêutica"],
  homiletics: ["Homiletics", "Homilética", "Homilética"],
  church_history: ["Church History", "Historia de la Iglesia", "História da Igreja"],
  apologetics: ["Apologetics", "Apologética", "Apologética"],
  leadership: ["Leadership", "Liderazgo", "Liderança"],
  missions: ["Missions", "Misiones", "Missões"],
  sermons: ["Sermons", "Sermones", "Sermões"],
  articles: ["Articles", "Artículos", "Artigos"],
};

interface Props {
  onBack: () => void;
  language: string;
  onOpenArticle: (id: string) => void;
  onNavigate?: (page: string) => void;
}

export function ChristianLibraryScreen({ onBack, language, onOpenArticle, onNavigate }: Props) {
  const [rows, setRows] = useState<any[]>([]);
  const [wordsCount, setWordsCount] = useState<number>(0);
  const [solasCount, setSolasCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const request = useRef<{ controller: AbortController; done: Promise<void> }>();

  const refreshLibrary = () => {
    if (request.current) return request.current.done;
    const controller = new AbortController();
    let failed = false;
    const signal = controller.signal;
    // Keep the main catalog and Academy usable while the optional counts load.
    const deadline = setTimeout(() => controller.abort(), 8000);
    const fail = () => { failed = true; if (request.current?.controller === controller) setLoadError(true); };
    setLoadError(false);
    const articles = (async () => {
      try {
        const {data, error} = await supabase.from("library_articles").select("*")
          .eq("is_published", true).order("category").order("order_index").abortSignal(signal);
        if (error) { fail(); return; }
        if (request.current?.controller === controller) setRows(data || []);
      } catch { fail(); }
      finally { if (request.current?.controller === controller) setLoading(false); }
    })();
    const count = async (table: "greek_words" | "solas", set: (value: number) => void) => {
      try {
        const result = await supabase.from(table).select("id", { count: "exact", head: true }).abortSignal(signal);
        if (result.error) { fail(); return; }
        if (request.current?.controller === controller) set(result.count || 0);
      } catch { fail(); }
    };
    const done = Promise.all([articles, count("greek_words", setWordsCount), count("solas", setSolasCount)]).then(() => {}).finally(() => {
      clearTimeout(deadline);
      if (request.current?.controller === controller) {
        if (!failed) setLoadError(false);
        request.current = undefined;
      }
    });
    request.current = { controller, done };
    return done;
  };
  useEffect(() => {
    void refreshLibrary();
    return () => {
      request.current?.controller.abort();
      request.current = undefined;
    };
  }, []);
  const libraryPull = usePullToRefresh(refreshLibrary);

  const title = L(language, "Library & Academy", "Biblioteca y Academia", "Biblioteca e Academia");

  const grouped: Record<string, any[]> = {};
  for (const r of rows) {
    (grouped[r.category] ||= []).push(r);
  }

  return (
    <SimpleScreen adaptive inheritBackground title={title} icon={<LibraryIcon className="w-6 h-6" />} onBack={onBack}>
      <div {...libraryPull.bind} className="relative">
        <PullRefreshIndicator refreshing={libraryPull.refreshing} pull={libraryPull.pull} />
        <div className="space-y-6">
        {/* Keep the original Prayer & Fire burgundy/gold theme; ABBA blue applies only inside its portal. */}
        <section aria-label="ABBA Academy" className="rounded-xl border border-[#681B3D]/25 bg-white p-4 dark:border-[#E5BB70]/30 dark:bg-[#220D19]/70">
          <div className="flex items-start gap-3">
            <img src="/abba-academy-official-logo.webp" width={320} height={213} alt="" className="w-16 shrink-0 rounded-md" />
            <div className="min-w-0">
              <h2 className="font-semibold text-[#461328] dark:text-white">ABBA Academy</h2>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                {L(language,
                  "Explore ABBA Academy and its biblical training programs.",
                  "Conoce ABBA Academy y sus programas de formación bíblica.",
                  "Conheça a ABBA Academy e seus programas de formação bíblica.")}
              </p>
              <button type="button" onClick={() => onNavigate?.("abba-academy")}
                className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#681B3D]/50 px-3 py-2 text-sm font-semibold text-[#681B3D] hover:bg-[#681B3D]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#681B3D] dark:border-[#E5BB70]/50 dark:text-[#E5BB70] dark:hover:bg-[#5C061F]/60 dark:focus-visible:outline-[#E5BB70]">
                {L(language, "Open ABBA Academy", "Entrar a ABBA Academy", "Entrar na ABBA Academy")}
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
              <p className="mt-2 text-xs text-zinc-700 dark:text-zinc-300">
                {L(language,
                  "Your access to private lessons depends on your Academy enrollment.",
                  "El acceso a las clases privadas depende de tu inscripción en la Academia.",
                  "O acesso às aulas privadas depende da sua matrícula na Academia.")}
              </p>
            </div>
          </div>
        </section>
        {loading && <p role="status" className="text-sm text-muted-foreground">{L(language,"Loading library…","Cargando la biblioteca…","Carregando a biblioteca…")}</p>}
        {loadError && (
          <div role="alert" className="rounded-xl border border-[#E5BB70]/30 p-4 text-center">
            <p>{L(language, "Some library content could not be loaded.", "No se pudo cargar parte del contenido de la biblioteca.", "Não foi possível carregar parte do conteúdo da biblioteca.")}</p>
            <button type="button" disabled={loading} onClick={() => void refreshLibrary()}
              className="mt-2 min-h-11 rounded-lg border border-[#E5BB70]/60 px-4 text-[#E5BB70]">
              {L(language, "Try again", "Intentar de nuevo", "Tentar novamente")}
            </button>
          </div>
        )}
        {(solasCount > 0 || wordsCount > 0) && (
          <section className="space-y-2">
            {solasCount > 0 && (
              <button
                onClick={() => onNavigate?.("solas")}
                className="w-full text-left rounded-xl border border-[#E5BB70]/30 bg-[#220D19]/80 p-3 hover:border-[#E5BB70]/70 hover:bg-[#5C061F]/35 flex items-center gap-3"
              >
                <Landmark className="w-5 h-5 text-[#E5BB70] shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-white">
                    {L(language, "The Five Solas", "Los Cinco Solas", "Os Cinco Solas")}
                  </div>
                  <div className="text-sm text-zinc-400 mt-0.5">
                    {L(language, "Reformation pillars of the faith",
                      "Pilares de la fe de la Reforma",
                      "Pilares da fé da Reforma")}
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#E5BB70]/70" />
              </button>
            )}
            {wordsCount > 0 && (
              <button
                onClick={() => onNavigate?.("greek-words")}
                className="w-full text-left rounded-xl border border-[#E5BB70]/30 bg-[#220D19]/80 p-3 hover:border-[#E5BB70]/70 hover:bg-[#5C061F]/35 flex items-center gap-3"
              >
                <GraduationCap className="w-5 h-5 text-[#E5BB70] shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-white">
                    {L(language, "Biblical Languages Library",
                      "Biblioteca de Lenguas Bíblicas",
                      "Biblioteca de Línguas Bíblicas")}
                  </div>
                  <div className="text-sm text-zinc-400 mt-0.5">
                    {wordsCount} {wordsCount === 1 ? L(language, "entry", "entrada", "entrada") : L(language, "entries", "entradas", "entradas")}
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#E5BB70]/70" />
              </button>
            )}
          </section>
        )}

        {Object.entries(grouped).map(([cat, list]) => {
          const labels = CATEGORY_LABELS[cat] || [cat, cat, cat];
          return (
            <section key={cat}>
              <h2 className="text-[#681B3D] dark:text-[#E5BB70] uppercase tracking-[0.2em] text-[11px] font-bold mb-2">
                {L(language, labels[0], labels[1], labels[2])}
              </h2>
              <div className="space-y-2">
                {list.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => onOpenArticle(a.id)}
                    className="w-full text-left rounded-xl border border-[#E5BB70]/20 bg-[#220D19]/80 p-3 hover:border-[#E5BB70]/70 hover:bg-[#5C061F]/35 flex items-center gap-3"
                  >
                    <div className="flex-1">
                      <div className="font-semibold text-white">{pick(a, "title", language)}</div>
                      {pick(a, "summary", language) && (
                        <div className="text-sm text-zinc-400 line-clamp-2 mt-0.5">
                          {pick(a, "summary", language)}
                        </div>
                      )}
                    </div>
                    <ChevronRight className="w-5 h-5 text-[#E5BB70]/70" />
                  </button>
                ))}
              </div>
            </section>
          );
        })}
        </div>
      </div>
    </SimpleScreen>
  );
}
/** App-native Academy UI. The backend must authorize every private request. */
export function AbbaAcademyPortalScreen({ onBack, language }: { onBack: () => void; language: string }) {
  const [access, setAccess] = useState<AcademyAccess>({ status: "unavailable" });
  const [loading, setLoading] = useState(true);
  const [selectedCourse, setSelectedCourse] = useState<string | null>(null);
  const [selectedLesson, setSelectedLesson] = useState<string | null>(null);
  const [sessionRevision, setSessionRevision] = useState(0);
  const [prayerFireAccountId, setPrayerFireAccountId] = useState<string | null>(null);
  const [accountIdCopied, setAccountIdCopied] = useState(false);
  const [savingCompletion, setSavingCompletion] = useState(false);
  const [completionError, setCompletionError] = useState(false);
  const [lessonResult, setLessonResult] = useState<{
    account: string | null; lessonId: string; content: AcademyLessonContent | null;
  } | null>(null);
  const [confirmedMediaRevision, setConfirmedMediaRevision] = useState(0);
  const [lessonContentLoading, setLessonContentLoading] = useState(false);
  const [mediaRetry, setMediaRetry] = useState(0);
  const lastPositionSent = useRef<Record<string, number>>({});
  const videoSaveQueue = useRef<Record<string, Promise<void>>>({});
  const initializedVideo = useRef(new WeakSet<HTMLVideoElement>());
  const academyAccount = useRef<string | null>();
  const accessRequest = useRef<AbortController>();
  const pendingAccess = useRef<Promise<void>>();
  const contentRequest = useRef<AbortController>();

  useEffect(() => {
    let mounted = true;
    let authRevision = 0;
    // Keep the support reference tied to the currently signed-in app account.
    // Otherwise switching accounts can leave the previous user's ID on screen.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
          authRevision += 1;
          if (mounted) {
            setPrayerFireAccountId(session?.user?.id ?? null);
            setAccountIdCopied(false);
          }
        }
      },
    );
    const initialRevision = authRevision;
    void supabase.auth.getUser().then(({ data, error }) => {
      if (mounted && initialRevision === authRevision) {
        setPrayerFireAccountId(error ? null : (data.user?.id ?? null));
      }
    }).catch(() => {
      if (mounted && initialRevision === authRevision) setPrayerFireAccountId(null);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);


  const refreshAcademy = () => {
    if (academyAccount.current === null) {
      setLoading(false);
      return Promise.resolve();
    }
    if (pendingAccess.current && !accessRequest.current?.signal.aborted) return pendingAccess.current;
    const controller = new AbortController();
    accessRequest.current = controller;
    // A pending media response belongs to the previous authorization check.
    // Keep already-mounted media until the latest check confirms or denies access.
    contentRequest.current?.abort();
    // Keep the current authorized lesson visible during routine refreshes.
    // Account changes explicitly clear access in the auth listener below.
    setLoading(true);
    const done = loadAcademyAccess(controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setAccess(value);
        if (value.status === "enrolled") setConfirmedMediaRevision(n => n + 1);
        // Keep the current lesson open when a background refresh returns it.
        // Clear selection immediately if enrollment or lesson access was revoked.
        setSelectedLesson((previous) => previous && value.status === "enrolled" &&
          value.lessons.some((lesson) => lesson.id === previous) ? previous : null);
        setSelectedCourse((previous) => previous && value.status !== "unavailable" &&
          value.courses.some((course) => course.id === previous) ? previous : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          // Never retain potentially stale enrollment after a failed refresh.
          setAccess({ status: "unavailable" });
          setSelectedLesson(null);
          setSelectedCourse(null);
        }
      })
      .finally(() => {
        if (accessRequest.current === controller) pendingAccess.current = undefined;
        if (!controller.signal.aborted) setLoading(false);
      });
    pendingAccess.current = done;
    return done;
  };
  useEffect(() => {
    void refreshAcademy();
    return () => accessRequest.current?.abort();
  }, [sessionRevision]);
  const academyPull = usePullToRefresh(refreshAcademy);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const nextAccount = session?.user?.id ?? null;
      if (event === "INITIAL_SESSION") {
        academyAccount.current = nextAccount;
        return;
      }
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" &&
          event !== "USER_UPDATED" && event !== "TOKEN_REFRESHED") return;

      // The auth client may emit SIGNED_IN again for the same active account.
      // This is not a change of student and must not close the lesson.
      if (nextAccount === academyAccount.current) {
        if (nextAccount && event !== "SIGNED_IN") setSessionRevision(value => value + 1);
        return;
      }
      academyAccount.current = nextAccount;
      accessRequest.current?.abort();
      contentRequest.current?.abort();
      lastPositionSent.current = {};
      videoSaveQueue.current = {};
      initializedVideo.current = new WeakSet();
      setLessonResult(null);
      setLessonContentLoading(false);
      setAccess({ status: "unavailable" });
      setSelectedCourse(null);
      setSelectedLesson(null);
      setCompletionError(false);
      setSavingCompletion(false);
      setSessionRevision(value => value + 1);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    // Refresh course catalog and progress when the student returns to the app.
    // A future authenticated Academy bridge can then surface newly published
    // lessons without requiring another TestFlight release.
    const refreshOnResume = () => {
      if (document.visibilityState === "visible") {
        void refreshAcademy();
      }
    };
    document.addEventListener("visibilitychange", refreshOnResume);
    // Keep the catalog current during long study sessions without a new build.
    // Pause network refreshes while the app is in the background.
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshAcademy();
      }
    }, 5 * 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", refreshOnResume);
      window.clearInterval(interval);
    };
  }, []);

  const authorizedLessonId = access.status === "enrolled" && selectedLesson &&
    access.lessons.some(lesson => lesson.id === selectedLesson) ? selectedLesson : null;

  useEffect(() => {
    const controller = new AbortController();
    contentRequest.current = controller;
    const owner = academyAccount.current;
    if (!authorizedLessonId || owner === null) {
      setLessonResult(null);
      setLessonContentLoading(false);
      return () => controller.abort();
    }
    setLessonContentLoading(true);
    getAcademyLessonContent(authorizedLessonId, controller.signal)
      .then(content => {
        if (!controller.signal.aborted && academyAccount.current === owner) {
          setLessonResult({ account: owner, lessonId: authorizedLessonId, content });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && academyAccount.current === owner) {
          setLessonResult({ account: owner, lessonId: authorizedLessonId, content: null });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && academyAccount.current === owner) setLessonContentLoading(false);
      });
    return () => controller.abort();
  }, [authorizedLessonId, confirmedMediaRevision, mediaRetry]);

  // Keep the same video element during a routine refresh, but never use
  // another lesson's or account's media while the next request is pending.
  const lessonContent = lessonResult?.account === academyAccount.current &&
    lessonResult?.lessonId === authorizedLessonId ? lessonResult.content : null;

  const enrolled = access.status === "enrolled";
  const courses = access.status === "unavailable" ? [] : access.courses;
  const activeCourse = courses.find((course) => course.id === selectedCourse);
  const lessons = enrolled && activeCourse
    ? access.lessons.filter((lesson) => lesson.course_id === activeCourse.id)
        .sort((a, b) => a.lesson_number - b.lesson_number)
    : [];
  const activeLesson = lessons.find((lesson) => lesson.id === selectedLesson);
  const lessonProgress = enrolled && activeLesson ? access.progress.find((item) => item.lesson_id === activeLesson.id) : undefined;
  const lessonIndex = activeLesson ? lessons.findIndex((item) => item.id === activeLesson.id) : -1;
  const previousLesson = lessonIndex > 0 ? lessons[lessonIndex - 1] : null;
  const nextLesson = lessonIndex >= 0 && lessonIndex < lessons.length - 1 ? lessons[lessonIndex + 1] : null;
  const percent = enrolled && activeCourse
    ? academyCompletionPercent(lessons, access.progress)
    : 0;
  const nextStudyLesson = enrolled && activeCourse
    ? lessons.find((lesson) => !access.progress.some(
        (item) => item.lesson_id === lesson.id && item.completed,
      ))
    : undefined;

  const playbackHandlers = (videoId: string, legacyMain = false) => {
    const supportsVideo = lessonContent?.video_progress !== undefined;
    const accountId = academyAccount.current;
    const lessonId = activeLesson?.id;
    if (!accountId || !lessonId || (!supportsVideo && !legacyMain)) return {};
    const key = `${accountId}:${lessonId}:${videoId}`;
    const bookmark = supportsVideo
      ? lessonContent?.video_progress?.find(row=>row.video_id === videoId)?.last_position_seconds ?? 0
      : lessonProgress?.last_position_seconds ?? 0;
    const persist = (event: SyntheticEvent<HTMLVideoElement>, mode: "time"|"pause"|"end") => {
      const seconds = Math.floor(event.currentTarget.currentTime);
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 86400 || academyAccount.current !== accountId) return;
      const previous = lastPositionSent.current[key] ?? bookmark;
      if (mode === "time" && (supportsVideo ? Math.abs(seconds - previous) : seconds - previous) < 20) return;
      if (supportsVideo && mode !== "end" && (seconds === 0 || (mode === "pause" && seconds === previous))) return;
      lastPositionSent.current[key] = seconds;
      const task = (videoSaveQueue.current[key] ?? Promise.resolve()).then(async () => {
        if (academyAccount.current !== accountId) return;
        const saved = await saveAcademyPlaybackPosition(lessonId, seconds, {accountId,
          ...(supportsVideo ? {videoId,completed:mode === "end"} : {})}).catch(()=>false);
        if (!saved && academyAccount.current === accountId && lastPositionSent.current[key] === seconds) delete lastPositionSent.current[key];
      });
      videoSaveQueue.current[key] = task;
      void task.finally(()=>{if (videoSaveQueue.current[key] === task) delete videoSaveQueue.current[key];});
    };
    return {
      onLoadedMetadata: (event: SyntheticEvent<HTMLVideoElement>) => {
        const player = event.currentTarget;
        if (initializedVideo.current.has(player) || !(Number.isFinite(player.duration) && player.duration > 0)) return;
        initializedVideo.current.add(player);
        if (player.currentTime === 0 && bookmark > 0 && bookmark < player.duration - 2) {
          player.currentTime = bookmark;
          lastPositionSent.current[key] = bookmark;
        }
      },
      onTimeUpdate: (event: SyntheticEvent<HTMLVideoElement>) => persist(event,"time"),
      onPause: (event: SyntheticEvent<HTMLVideoElement>) => persist(event,"pause"),
      ...(supportsVideo ? {onEnded: (event: SyntheticEvent<HTMLVideoElement>) => persist(event,"end")} : {}),
    };
  };

  return (
    <section {...academyPull.bind} className="relative min-h-full w-full bg-[#071A34] px-4 py-6 text-white sm:px-5 sm:py-8" aria-label="ABBA Academy">
      <PullRefreshIndicator refreshing={academyPull.refreshing} pull={academyPull.pull} />
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/abba-academy-official-logo.webp" width={320} height={213} alt="" className="w-14 shrink-0 rounded-md" />
            <h1 className="text-xl font-semibold tracking-wide text-[#D9BD81]">ABBA Academy</h1>
          </div>
          <button type="button" onClick={() => {
            if (selectedLesson) setSelectedLesson(null);
            else if (selectedCourse) setSelectedCourse(null);
            else onBack();
          }} className="min-h-11 max-w-full rounded-lg border border-[#365D87] px-3 py-2 text-sm text-white hover:bg-[#102A4A]"
            aria-label={L(language, "Go back", "Regresar", "Voltar")}>
            {selectedLesson
              ? L(language, "All lessons", "Todas las lecciones", "Todas as aulas")
              : selectedCourse
                ? L(language, "All courses", "Todos los cursos", "Todos os cursos")
                : L(language, "Back to Prayer & Fire", "Volver a Prayer & Fire", "Voltar ao Prayer & Fire")}
          </button>
        </div>
        {loading && access.status === "unavailable" ? (
          <p role="status" className="text-slate-200">
            {L(language, "Checking your Academy access…", "Verificando tu acceso a la Academia…", "Verificando seu acesso à Academia…")}
          </p>
        ) : access.status === "unavailable" ? (
          <div className="rounded-2xl border border-[#365D87] bg-[#102A4A] p-6">
            <GraduationCap className="mb-4 h-10 w-10 text-[#D9BD81]" aria-hidden="true" />
            <h2 className="text-xl font-semibold">
              {L(language, "We couldn’t sync your Academy access", "No pudimos sincronizar tu acceso a la Academia", "Não conseguimos sincronizar seu acesso à Academia")}
            </h2>
            <p className="mt-3 text-sm leading-6 text-slate-200">
              {L(language, "This doesn’t mean you’re not enrolled. Check your connection and try again.",
                "Esto no significa que no estés matriculado. Comprueba tu conexión e inténtalo de nuevo.",
                "Isso não significa que você não esteja matriculado. Verifique sua conexão e tente novamente.")}
            </p>
            <button type="button" onClick={() => void refreshAcademy()}
              className="mt-5 rounded-lg border border-[#D9BD81] px-4 py-2 text-sm text-[#D9BD81]">
              {L(language, "Try again", "Intentar de nuevo", "Tentar novamente")}
            </button>
          </div>
        ) : access.status === "link_required" ? (
          <div role="status" className="rounded-2xl border border-[#365D87] bg-[#102A4A] p-6">
            <GraduationCap className="mb-4 h-10 w-10 text-[#D9BD81]" aria-hidden="true" />
            <h2 className="text-xl font-semibold">
              {L(language, "Connect your Academy account", "Conecta tu cuenta de la Academia", "Conecte sua conta da Academia")}
            </h2>
            <p className="mt-3 text-sm leading-6 text-slate-200">
              {L(language,
                "If you already have a confirmed enrollment, the Academy team can help link it to your Prayer & Fire account. Your courses and progress will appear here once the accounts are linked.",
                "Si ya tienes una matrícula confirmada, el equipo de la Academia puede ayudarte a vincularla con tu cuenta de Prayer & Fire. Tus cursos y tu progreso aparecerán aquí una vez que se vinculen las cuentas.",
                "Se você já tem matrícula confirmada, a equipe da Academia pode ajudar a vinculá-la à sua conta do Prayer & Fire. Seus cursos e seu progresso aparecerão aqui após a vinculação.")}
            </p>
            {courses.length > 0 && (
              <section className="mt-5 space-y-3" aria-label={L(language,
                "Available Academy courses", "Cursos disponibles de la Academia", "Cursos disponíveis da Academia")}>
                <h3 className="text-sm font-semibold text-[#D9BD81]">
                  {L(language, "Explore our courses", "Conoce nuestros cursos", "Conheça nossos cursos")}
                </h3>
                {courses.map((course) => (
                  <div key={course.id} className="rounded-lg border border-[#365D87] p-4">
                    <h4 className="font-semibold text-[#D9BD81]">{course.title}</h4>
                    <p className="mt-2 text-xs text-slate-300">
                      {L(language,
                        "Course preview only. Lessons require a verified enrollment.",
                        "Solo vista previa. Las lecciones requieren una inscripción verificada.",
                        "Apenas prévia. As aulas exigem matrícula verificada.")}
                    </p>
                  </div>
                ))}
              </section>
            )}
            {prayerFireAccountId && (
              <div className="mt-5 rounded-lg border border-[#365D87] p-3">
                <p className="mb-2 text-xs text-slate-300">
                  {L(language,
                    "Prayer & Fire account reference for verified Academy support",
                    "Referencia de tu cuenta Prayer & Fire para el soporte autorizado de la Academia",
                    "Referência da sua conta Prayer & Fire para o suporte autorizado da Academia")}
                </p>
                <input readOnly value={prayerFireAccountId} aria-label={L(language, "Account reference", "Referencia de cuenta", "Referência da conta")}
                  className="w-full rounded bg-[#071A34] px-2 py-2 text-xs text-white" onFocus={(event) => event.currentTarget.select()} />
                <button type="button"
                  className="mt-2 rounded-lg border border-[#D9BD81] px-3 py-2 text-xs text-[#D9BD81]"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(prayerFireAccountId);
                      setAccountIdCopied(true);
                    } catch {
                      setAccountIdCopied(false);
                    }
                  }}>
                  {accountIdCopied
                    ? L(language, "Copied", "Copiado", "Copiado")
                    : L(language, "Copy account reference", "Copiar referencia", "Copiar referência")}
                </button>
              </div>
            )}
            <button type="button" onClick={() => void refreshAcademy()}
              className="mt-5 rounded-lg border border-[#D9BD81] px-4 py-2 text-sm text-[#D9BD81]">
              {L(language, "Check again", "Verificar de nuevo", "Verificar novamente")}
            </button>
          </div>
        ) : access.status === "not_enrolled" ? (
          <div className="rounded-2xl border border-[#365D87] bg-[#102A4A] p-6">
            <GraduationCap className="mb-4 h-10 w-10 text-[#D9BD81]" aria-hidden="true" />
            <h2 className="text-xl font-semibold">{L(language, "Welcome to ABBA Academy", "Te damos la bienvenida a ABBA Academy", "Boas-vindas à ABBA Academy")}</h2>
            <p className="mt-3 text-sm leading-6 text-slate-200">
              {L(language, "We don’t see an active enrollment for this account yet. Once the Academy confirms your enrollment on the account linked to Prayer & Fire, your courses, lessons and progress will appear here.",
                "Aún no vemos una matrícula activa para esta cuenta. Cuando la Academia confirme tu matrícula en la cuenta vinculada a Prayer & Fire, aquí aparecerán tus cursos, lecciones y progreso.",
                "Ainda não encontramos matrícula ativa nesta conta. Quando a Academia confirmar sua matrícula na conta vinculada ao Prayer & Fire, seus cursos, aulas e progresso aparecerão aqui.")}
            </p>
            {courses.length > 0 && (
              <section className="mt-5 space-y-2" aria-label={L(language, "Course preview", "Vista previa de cursos", "Prévia dos cursos")}>
                <h3 className="text-sm font-semibold text-[#D9BD81]">{L(language, "Course preview", "Vista previa de cursos", "Prévia dos cursos")}</h3>
                <ul className="list-inside list-disc text-sm text-slate-200">
                  {courses.map((course) => <li key={course.id}>{course.title}</li>)}
                </ul>
              </section>
            )}
            <button type="button" onClick={() => void refreshAcademy()} disabled={loading}
              className="mt-5 rounded-lg border border-[#D9BD81] px-4 py-2 text-sm text-[#D9BD81] disabled:opacity-50">
              {L(language, "Check enrollment again", "Volver a verificar la matrícula", "Verificar matrícula novamente")}
            </button>
          </div>
        ) : courses.length === 0 ? (
          <div role="status" className="rounded-2xl border border-[#365D87] bg-[#102A4A] p-6">
            <GraduationCap className="mb-4 h-10 w-10 text-[#D9BD81]" aria-hidden="true" />
            <h2 className="text-xl font-semibold">{L(language, "Your enrollment is confirmed", "Tu matrícula está confirmada", "Sua matrícula está confirmada")}</h2>
            <p className="mt-3 text-sm leading-6 text-slate-200">
              {L(language, "Your courses and lessons will appear here when they’re available.",
                "Tus cursos y lecciones aparecerán aquí cuando estén disponibles.",
                "Seus cursos e suas aulas aparecerão aqui quando estiverem disponíveis.")}
            </p>
            <button type="button" onClick={() => void refreshAcademy()} disabled={loading}
              className="mt-5 rounded-lg border border-[#D9BD81] px-4 py-2 text-sm text-[#D9BD81] disabled:opacity-50">
              {L(language, "Check again", "Verificar de nuevo", "Verificar novamente")}
            </button>
          </div>
        ) : (
          <div>
            {!activeCourse ? (
              <>
                <h2 className="mb-4 text-lg font-semibold">{L(language, "My courses", "Mis cursos", "Meus cursos")}</h2>
                {courses.map((course) => (
                  <button key={course.id} type="button" onClick={() => setSelectedCourse(course.id)}
                    className="mb-3 block w-full rounded-xl border border-[#365D87] bg-[#102A4A] p-5 text-left">
                    <span className="block font-semibold text-[#D9BD81]">{course.title}</span>
                    <span className="mt-1 block text-sm text-slate-200">{course.description}</span>
                    {access.status === "enrolled" && (
                      <span className="mt-2 block text-xs text-slate-200">
                        {L(language, "Progress", "Progreso", "Progresso")}: {academyCompletionPercent(
                          access.lessons.filter((lesson) => lesson.course_id === course.id), access.progress,
                        )}%
                      </span>
                    )}
                  </button>
                ))}
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold">{activeCourse.title}</h2>
                  <button type="button" disabled={loading}
                    onClick={() => void refreshAcademy()}
                    aria-label={L(language, "Refresh course and progress", "Actualizar curso y progreso", "Atualizar curso e progresso")}
                    className="rounded-lg border border-[#D9BD81] px-3 py-2 text-xs text-[#D9BD81] disabled:opacity-50">
                    {loading
                      ? L(language, "Updating…", "Actualizando…", "Atualizando…")
                      : L(language, "Refresh", "Actualizar", "Atualizar")}
                  </button>
                </div>
                <p className="my-3 text-sm text-slate-200">
                  {L(language, "Completed", "Completado", "Concluído")}: {percent}%
                  {" · "}
                  {lessons.filter((lesson) => access.status === "enrolled" &&
                    access.progress.some((item) => item.lesson_id === lesson.id && item.completed)).length}
                  /{lessons.length} {L(language, "lessons", "lecciones", "aulas")}
                </p>
                {!activeLesson && nextStudyLesson && (
                  <button type="button" onClick={() => setSelectedLesson(nextStudyLesson.id)}
                    className="mb-5 rounded-lg bg-[#D9BD81] px-4 py-3 text-sm font-semibold text-[#071A34]">
                    {L(language, "Continue studying", "Continuar estudiando", "Continuar estudando")}
                    {" · "}{L(language, "Lesson", "Lección", "Aula")} {nextStudyLesson.lesson_number}
                  </button>
                )}
                {!activeLesson && lessons.length > 0 && !nextStudyLesson && (
                  <p role="status" className="mb-5 rounded-lg border border-[#D9BD81] p-3 text-sm text-[#D9BD81]">
                    {L(language,
                      "All available lessons completed. You can select any lesson to review.",
                      "Completaste todas las lecciones disponibles. Puedes seleccionar cualquiera para repasarla.",
                      "Você concluiu todas as aulas disponíveis. Selecione uma aula para revisar.")}
                  </p>
                )}
                <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
                  aria-label={L(language, "Course progress", "Progreso del curso", "Progresso do curso")}
                  className="mb-5 h-2 overflow-hidden rounded-full bg-[#365D87]">
                  <div className="h-full bg-[#D9BD81]" style={{ width: `${percent}%` }} />
                </div>
                {lessons.length === 0 && (
                  <p role="status" className="rounded-xl border border-[#365D87] p-4 text-sm text-slate-200">
                    {L(language, "There are no available lessons in this course yet.",
                      "Todavía no hay lecciones disponibles en este curso.",
                      "Ainda não há aulas disponíveis neste curso.")}
                  </p>
                )}
                {activeLesson ? (
                  <div className="rounded-xl border border-[#365D87] bg-[#102A4A] p-5">
                    <p className="text-xs text-[#D9BD81]">{L(language, "Lesson", "Lección", "Aula")} {activeLesson.lesson_number}</p>
                    <h3 className="mt-1 text-xl font-semibold">{activeLesson.title}</h3>
                    {activeLesson.description && <p className="mt-3 text-sm text-slate-200">{activeLesson.description}</p>}
                    {activeLesson.summary && (
                      <div className="mt-5">
                        <h4 className="mb-2 font-semibold text-[#D9BD81]">
                          {L(language, "Lesson summary", "Resumen de la lección", "Resumo da aula")}
                        </h4>
                        <p className="whitespace-pre-wrap text-sm leading-6 text-slate-200">{activeLesson.summary}</p>
                      </div>
                    )}
                    <p className="mt-5 text-sm text-slate-200">
                      {lessonProgress?.completed ? L(language, "Completed", "Completada", "Concluída") : L(language, "Not completed", "Pendiente", "Pendente")}
                    </p>
                    {!lessonProgress?.completed && (
                      <div className="mt-3">
                        <button type="button" disabled={savingCompletion} onClick={async () => {
                          setSavingCompletion(true);
                          setCompletionError(false);
                          try {
                            const saved = await completeAcademyLesson(activeLesson.id);
                            if (saved) {
                              await pendingAccess.current;
                              void refreshAcademy();
                            }
                            else setCompletionError(true);
                          } finally {
                            setSavingCompletion(false);
                          }
                        }}
                          className="rounded-lg border border-[#D9BD81] px-4 py-2 text-sm font-semibold text-[#D9BD81] disabled:opacity-50">
                          {savingCompletion
                            ? L(language, "Saving…", "Guardando…", "Salvando…")
                            : L(language, "Mark lesson complete", "Marcar lección como completada", "Marcar aula como concluída")}
                        </button>
                        {completionError && <p role="alert" className="mt-2 text-sm text-slate-200">
                          {L(language,
                            "Progress could not be saved. Check your connection or enrollment and try again.",
                            "No se pudo guardar el progreso. Verifica tu conexión o inscripción e inténtalo nuevamente.",
                            "Não foi possível salvar seu progresso. Verifique a conexão ou matrícula e tente novamente.")}
                        </p>}
                      </div>
                    )}
                    {lessonProgress && lessonProgress.last_position_seconds > 0 && (
                      <p className="mt-2 text-xs text-slate-300">
                        {L(language, "Saved playback position", "Posición guardada", "Posição salva")}:
                        {" "}{Math.floor(lessonProgress.last_position_seconds / 60)}:{String(Math.floor(lessonProgress.last_position_seconds % 60)).padStart(2, "0")}
                      </p>
                    )}
                    <nav className="mt-5 flex flex-wrap gap-3" aria-label="Lesson navigation">
                      {previousLesson && <button type="button" onClick={() => setSelectedLesson(previousLesson.id)} className="rounded-lg border border-[#D9BD81] px-4 py-2 text-sm text-[#D9BD81]">
                        {L(language, "Previous lesson", "Lección anterior", "Aula anterior")}
                      </button>}
                      {nextLesson && <button type="button" onClick={() => setSelectedLesson(nextLesson.id)} className="rounded-lg border border-[#D9BD81] px-4 py-2 text-sm text-[#D9BD81]">
                        {L(language, "Next lesson", "Siguiente lección", "Próxima aula")}
                      </button>}
                    </nav>
                    <section className="mt-5 space-y-4" aria-label={L(language, "Lesson media", "Material de la lección", "Material da aula")}>
                      {lessonContentLoading && !lessonContent && (
                        <p role="status" className="text-sm text-slate-300">
                          {L(language, "Loading lesson media…", "Cargando el contenido…", "Carregando o conteúdo…")}
                        </p>
                      )}
                      {!lessonContentLoading && !lessonContent && (
                        <div className="rounded-lg border border-[#365D87] p-3 text-sm text-slate-300">
                          {L(language,
                            "Lesson media could not be loaded. Check your connection and try again.",
                            "No se pudo cargar el contenido. Revisa tu conexión e inténtalo de nuevo.",
                            "Não foi possível carregar o conteúdo. Verifique a conexão e tente novamente.")}
                          <button type="button" onClick={() => setMediaRetry(n => n + 1)}
                            className="mt-3 block rounded-lg border border-[#D9BD81] px-3 py-2 text-xs text-[#D9BD81]">
                            {L(language, "Retry lesson media", "Reintentar contenido", "Tentar conteúdo novamente")}
                          </button>
                        </div>
                      )}
                      {lessonContent?.playback_id && (
                        <div>
                          <h4 className="mb-2 text-sm font-semibold text-[#D9BD81]">
                            {L(language, "Main video", "Video principal", "Vídeo principal")}
                          </h4>
                          <video key={lessonContent.playback_id} controls playsInline preload="metadata"
                            className="w-full rounded-lg bg-black" src={`https://stream.mux.com/${lessonContent.playback_id}.m3u8`}
                            {...playbackHandlers(lessonContent.playback_id,true)}>
                            {L(language, "Your device cannot play this video.", "Tu dispositivo no puede reproducir este video.", "Seu dispositivo não pode reproduzir este vídeo.")}
                          </video>
                        </div>
                      )}
                      {lessonContent?.extra_videos.map((video, index) => (
                        <div key={video.playback_id}>
                          <h4 className="mb-2 text-sm font-semibold text-[#D9BD81]">{video.name || `Video ${index + 2}`}</h4>
                          <video controls playsInline preload="metadata" className="w-full rounded-lg bg-black"
                            src={`https://stream.mux.com/${video.playback_id}.m3u8`} {...playbackHandlers(video.playback_id)} />
                        </div>
                      ))}
                      {lessonContent && lessonContent.resources.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-sm font-semibold text-[#D9BD81]">
                            {L(language, "Lesson resources", "Materiales de la lección", "Materiais da aula")}
                          </h4>
                          {lessonContent.resources.map((resource, index) => (
                            <a key={index} href={resource.url} target="_blank" rel="noopener noreferrer"
                              className="block rounded-lg border border-[#365D87] px-3 py-2 text-sm text-slate-100 underline">
                              {resource.name}
                            </a>
                          ))}
                        </div>
                      )}
                      {lessonContent && !lessonContent.playback_id &&
                        lessonContent.extra_videos.length === 0 && lessonContent.resources.length === 0 && (
                        <p role="status" className="rounded-lg border border-[#365D87] p-3 text-sm text-slate-300">
                          {L(language,
                            "No videos or resources have been added to this lesson yet.",
                            "Todavía no se han agregado videos ni materiales a esta lección.",
                            "Ainda não foram adicionados vídeos ou materiais a esta aula.")}
                        </p>
                      )}
                    </section>
                  </div>
                ) : lessons.map((lesson) => (
                  <button type="button" onClick={() => setSelectedLesson(lesson.id)}
                    key={lesson.id} className="mb-3 block w-full rounded-xl border border-[#365D87] bg-[#102A4A] p-4 text-left">
                    <span className="text-xs text-[#D9BD81]">
                      {L(language, "Lesson", "Lección", "Aula")} {lesson.lesson_number}
                    </span>
                    <h3 className="font-semibold">{lesson.title}</h3>
                    {lesson.duration_minutes !== null && (
                      <p className="mt-1 text-xs text-slate-300">
                        {lesson.duration_minutes} {L(language, "min", "min", "min")}
                      </p>
                    )}
                    <p className="mt-1 text-sm text-slate-200">{lesson.description}</p>
                    <span className="mt-2 block text-xs text-slate-300">
                      {access.progress.some((item) => item.lesson_id === lesson.id && item.completed)
                        ? L(language, "Completed", "Completada", "Concluída")
                        : L(language, "Not completed", "Pendiente", "Pendente")}
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
