import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

import { OFFICIAL_PRAYER_FIRE_LOGO } from "@/lib/prayerFireBrand";
export const brandLogoChanged = "pf-brand-logo-updated";

export function useBrandLogo() {
  const [logo, setLogo] = useState(OFFICIAL_PRAYER_FIRE_LOGO);
  useEffect(() => {
    let active = true;
    let requestId = 0;
    const refresh = async () => {
      const currentRequest = ++requestId;
      const { data, error } = await supabase.from("app_branding").select("logo_path").eq("id", "global").maybeSingle();
      if (!active || currentRequest !== requestId) return;
      if (error) { console.warn("Branding configuration not available:", error.message); return; }
      const path = data?.logo_path;
      const next = typeof path === "string" && /^logos\/[a-zA-Z0-9._-]+$/.test(path)
        ? supabase.storage.from("pf-branding").getPublicUrl(path).data.publicUrl
        : OFFICIAL_PRAYER_FIRE_LOGO;
      setLogo(next);
    };
    void refresh();
    const listener = () => void refresh();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener(brandLogoChanged, listener);
    window.addEventListener("focus", listener);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener(brandLogoChanged, listener);
      window.removeEventListener("focus", listener);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
  return logo;
}
