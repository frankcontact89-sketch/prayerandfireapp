import { LoaderCircle } from "lucide-react";
import { useAppLanguage } from "@/lib/app-language";

export function PullRefreshIndicator({ refreshing, pull }: { refreshing: boolean; pull: number }) {
  const { language } = useAppLanguage();
  if (!refreshing && pull <= 0.1) return null;
  const label = language === "es" ? "Actualizando…" : language === "pt" ? "Atualizando…" : "Refreshing…";
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center">
      <span
        role={refreshing ? "status" : undefined}
        aria-hidden={refreshing ? undefined : true}
        className="mt-1 rounded-full border border-border bg-card p-2 text-primary shadow-sm motion-safe:transition-[opacity,transform]"
        style={refreshing ? undefined : { opacity: pull, transform: `translateY(${Math.round(pull * 16 - 4)}px)` }}
      >
        <LoaderCircle aria-hidden="true" className={refreshing ? "size-5 motion-safe:animate-spin" : "size-5"}
          style={refreshing ? undefined : { transform: `rotate(${Math.round(pull * 270)}deg)` }} />
        {refreshing && <span className="sr-only">{label}</span>}
      </span>
    </div>
  );
}
