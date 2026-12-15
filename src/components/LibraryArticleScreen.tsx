import React, { useEffect, useState } from "react";
import { Library as LibraryIcon } from "lucide-react";
import { SimpleScreen } from "./SimpleScreen";
import { supabase } from "@/integrations/supabase/client";
import { L, pick } from "./content/lang";
import { MarkdownView } from "./content/MarkdownView";
import { ContentActions } from "./content/ContentActions";

interface Props {
  articleId: string;
  onBack: () => void;
  language: string;
}

export function LibraryArticleScreen({ articleId, onBack, language }: Props) {
  const [state, setState] = useState<{ id: string; status: "loading" | "error" | "missing" | "ready"; row?: any }>(
    {id:articleId,status:"loading"},
  );
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setState({id:articleId,status:"loading"});
    const timer = setTimeout(() => controller.abort(), 8000);
    void (async () => {
      try {
        const { data, error } = await supabase.from("library_articles").select("*")
          .eq("id", articleId).eq("is_published", true).abortSignal(controller.signal).maybeSingle();
        if (active) setState({id:articleId,status:error?"error":data?"ready":"missing",row:data});
      } catch {
        if (active) setState({id:articleId,status:"error"});
      } finally { clearTimeout(timer); }
    })();
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [articleId, retry]);

  const status = state.id === articleId ? state.status : "loading";
  const row = state.row;
  if (status !== "ready" || !row) {
    const notice = status === "error" ? L(language,"Could not load this article.","No se pudo cargar este artículo.","Não foi possível carregar este artigo.") :
      status === "missing" ? L(language,"This article is not available.","Este artículo no está disponible.","Este artigo não está disponível.") :
      L(language,"Loading article…","Cargando el artículo…","Carregando o artigo…");
    return (
      <SimpleScreen adaptive title={L(language,"Library","Biblioteca","Biblioteca")} icon={<LibraryIcon className="w-6 h-6" />} onBack={onBack}>
        <div role={status === "error" ? "alert" : "status"} className="py-8 text-center text-muted-foreground">
          <p>{notice}</p>
          {status === "error" && <button className="mt-3 min-h-11 rounded-xl border border-border px-4 font-semibold text-foreground" onClick={() => setRetry(n => n + 1)}>
            {L(language,"Try again","Intentar de nuevo","Tentar novamente")}
          </button>}
        </div>
      </SimpleScreen>
    );
  }

  const title = pick(row, "title", language);
  const summary = pick(row, "summary", language);
  const body = pick(row, "body", language);

  return (
    <SimpleScreen adaptive title={title} icon={<LibraryIcon className="w-6 h-6" />} onBack={onBack}>
      {summary && <p className="text-muted-foreground -mt-2 mb-4">{summary}</p>}
      {body && <MarkdownView text={body} language={language} />}
      <ContentActions
        itemType="article"
        itemId={row.id}
        title={title}
        language={language}
      />
    </SimpleScreen>
  );
}