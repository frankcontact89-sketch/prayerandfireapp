import { useEffect, useState } from "react";
import { sha256 } from "js-sha256";
import { supabase } from "@/integrations/supabase/client";
import { withAuthDeadline } from "@/lib/auth-connection";

// The account that originally owned the global panel. The UUID pin controls
// this entry point only; Supabase still checks its actual admin role and RLS.
const PRIMARY_ADMIN_UUID_HASH = "b1047a3fdbcd62c9be0bc4df2c8f4e0aa9b27becebf56b23b56446d6c4020f06";

export function isPrimaryAdminIdentity(userId: string | undefined) {
  return typeof userId === "string" && sha256(userId.toLowerCase()) === PRIMARY_ADMIN_UUID_HASH;
}

export function usePrimaryAdminAccess(userId: string | undefined, enabled: boolean) {
  const [checked, setChecked] = useState<{ userId: string; allowed: boolean }>();
  const candidate = enabled && isPrimaryAdminIdentity(userId);

  useEffect(() => {
    if (!candidate || !userId) {
      setChecked(undefined);
      return;
    }
    let current = true;
    let pending = false;
    const controller = new AbortController();

    async function verify() {
      if (pending || !current || !userId) return;
      pending = true;
      let allowed = false;
      try {
        const identity = await withAuthDeadline(supabase.auth.getUser(), 5000);
        if (!current) return;
        if (!identity.error && identity.data.user?.id === userId) {
          const role = await withAuthDeadline(supabase.from("user_roles").select("role")
            .eq("user_id", userId).eq("role", "admin").abortSignal(controller.signal).maybeSingle(), 5000);
          allowed = !role.error && role.data?.role === "admin";
        }
      } catch {
        // A missing session, timeout, or role error never opens the panel.
      } finally {
        pending = false;
        if (current) setChecked({ userId, allowed });
      }
    }
    void verify();
    window.addEventListener("focus", verify);
    window.addEventListener("online", verify);
    return () => {
      current = false;
      controller.abort();
      window.removeEventListener("focus", verify);
      window.removeEventListener("online", verify);
    };
  }, [candidate, userId]);

  const matching = checked?.userId === userId ? checked : undefined;
  return { isAdmin: candidate && matching?.allowed === true, loading: candidate && !matching };
}
