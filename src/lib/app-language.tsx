import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type AppLanguage = "en" | "es" | "pt";
const storageKey = "pf_lang";
const normalize = (value: string | null): AppLanguage =>
  value === "es" || value === "pt" ? value : "en";

const AppLanguageContext = createContext<{
  language: AppLanguage;
  setLanguage: (value: string) => void;
} | null>(null);

export function AppLanguageProvider({ children }: { children: ReactNode }) {
  const [language, update] = useState<AppLanguage>(() => {
    try { return normalize(localStorage.getItem(storageKey)); }
    catch { return "en"; }
  });
  const setLanguage = useCallback((value: string) => {
    const next = normalize(value);
    update(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Keep the in-memory preference. */ }
  }, []);
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  const preference = useMemo(() => ({ language, setLanguage }), [language, setLanguage]);
  return <AppLanguageContext.Provider value={preference}>{children}</AppLanguageContext.Provider>;
}

export function useAppLanguage() {
  const value = useContext(AppLanguageContext);
  if (!value) throw new Error("AppLanguageProvider is required");
  return value;
}
