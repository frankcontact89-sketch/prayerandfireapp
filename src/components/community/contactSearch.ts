import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export function useContactSearch(query: string, enabled: boolean) {
  const [people, setPeople] = useState<{ id: string; username: string | null; avatar_url: string | null }[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const term = query.trim();
    const controller = new AbortController();
    setPeople([]);
    setFailed(false);
    if (!enabled || term.length < 2) { setLoading(false); return; }
    setLoading(true);
    const timer = window.setTimeout(() => {
      void supabase.rpc("community_find_contacts", { _query: term }).abortSignal(controller.signal).then(({ data, error }) => {
        if (!active) return;
        setPeople(data ?? []);
        setFailed(!!error);
        setLoading(false);
      });
    }, 400);
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [query, enabled]);
  return { people, loading, failed };
}
