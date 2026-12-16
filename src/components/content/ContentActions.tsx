import React, { useEffect, useState } from "react";
import { StickyNote, X, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { L } from "./lang";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";

export type ContentItemType =
  | "article"
  | "sola"
  | "greek_word"
  | "devotional"
  | "reading_plan";

interface Props {
  itemType: ContentItemType;
  itemId: string;
  title: string;
  language: string;
}

export function ContentActions(props: Props) {
  return <NoteEditor key={`${props.itemType}:${props.itemId}`} {...props} />;
}

function NoteEditor({ itemType, itemId, language }: Props) {
  const [userId, setUserId] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteContent, setNoteContent] = useState("");
  const [noteId, setNoteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const { data } = await supabase.auth.getUser();
      const uid = data.user?.id || null;
      if (controller.signal.aborted) return;
      setUserId(uid);
      if (!uid) return;
      const { data: note } = await supabase
        .from("user_notes")
        .select("id, content")
        .eq("user_id", uid)
        .eq("item_type", itemType)
        .eq("item_id", itemId)
        .abortSignal(controller.signal).maybeSingle();
      if (!controller.signal.aborted && note) {
        setNoteId(note.id);
        setNoteContent(note.content || "");
      }
    })();
    return () => controller.abort();
  }, [itemType, itemId]);

  const requireAuth = () => {
    if (!userId) {
      toast({
        title: L(language, "Sign in required", "Inicia sesión", "Faça login"),
        description: L(
          language,
          "Sign in to add notes.",
          "Inicia sesión para agregar notas.",
          "Faça login para adicionar notas."
        ),
      });
      return false;
    }
    return true;
  };

  const saveNote = async () => {
    if (!requireAuth() || saving) return;
    setSaving(true);
    try {
      const {data:{user},error:authError} = await supabase.auth.getUser();
      if (authError || user?.id !== userId) throw new Error("note_account_changed");
      const result = noteId
        ? await supabase.from("user_notes").update({content: noteContent})
          .eq("id", noteId).eq("user_id", userId!).eq("item_type", itemType).eq("item_id", itemId)
          .select("id").maybeSingle()
        : await supabase.from("user_notes").insert({
          user_id: userId!, item_type: itemType, item_id: itemId, content: noteContent,
        }).select("id").maybeSingle();
      if (result.error || !result.data?.id) throw new Error("note_not_saved");
      setNoteId(result.data.id);
      toast({
        title: L(language, "Note saved", "Nota guardada", "Nota salva"),
      });
      setNoteOpen(false);
    } catch {
      toast({
        title: L(language, "Could not save the note. Try again.", "No se pudo guardar la nota. Intenta de nuevo.", "Não foi possível salvar a nota. Tente novamente."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="mt-6">
        <button
          onClick={() => {
            if (requireAuth()) setNoteOpen(true);
          }}
          className={`w-full flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium transition ${
            noteContent
              ? "border-[#E5BB70] bg-[#5C061F]/35 text-[#E5BB70]"
              : "border-[#E5BB70]/30 text-[#E5BB70] hover:bg-[#5C061F]/35"
          }`}
        >
          <StickyNote className="w-4 h-4" />
          <span className="truncate">
            {noteContent
              ? L(language, "Edit note", "Editar nota", "Editar nota")
              : L(language, "Add note", "Agregar nota", "Adicionar nota")}
          </span>
        </button>
      </div>

      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent
          className="bg-zinc-950 border-zinc-800 text-white top-2 translate-y-0 w-[calc(100%-2rem)] max-w-md flex flex-col p-4 gap-3 h-[80vh] max-h-[80vh]"
          style={{ paddingBottom: `calc(env(safe-area-inset-bottom) + 24px)` }}
        >
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-white">
              {L(language, "Your note", "Tu nota", "Sua nota")}
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto flex">
            <textarea
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder={L(
                language,
                "Write your thoughts…",
                "Escribe tus pensamientos…",
                "Escreva seus pensamentos…"
              )}
              className="w-full flex-1 resize-none rounded-lg bg-zinc-900 border border-zinc-800 p-3 text-white focus:outline-none focus:border-[#E5BB70]"
            />
          </div>
          <DialogFooter className="gap-2 flex-row justify-end shrink-0 mt-2">
            <button
              onClick={() => setNoteOpen(false)}
              className="rounded-lg border border-zinc-700 text-zinc-300 px-4 py-2 text-sm flex items-center gap-1"
            >
              <X className="w-4 h-4" />
              {L(language, "Cancel", "Cancelar", "Cancelar")}
            </button>
            <button
              onClick={saveNote}
              disabled={saving}
              className="min-h-11 rounded-lg bg-[#5C061F] text-[#FFE6BF] font-bold px-4 py-2 text-sm flex items-center gap-1 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {L(language, "Save note", "Guardar nota", "Salvar nota")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
