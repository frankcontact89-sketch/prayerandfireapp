import React from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

interface SimpleScreenProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  adaptive?: boolean;
  theme?: "default" | "prayer-fire";
}

export function SimpleScreen({ title, subtitle, onBack, icon, children, theme = "default", adaptive = false }: SimpleScreenProps) {
  return (
    <div className={adaptive ? "bg-background text-foreground" : "bg-black text-white"}>
      <div className="max-w-[430px] md:max-w-[680px] lg:max-w-[820px] mx-auto px-5 pt-1 pb-8">
        <div className="flex items-center gap-2 mb-4">
          <Button variant="ghost" size="icon" onClick={onBack} className={theme === "prayer-fire" ? "text-slate-300 hover:bg-slate-800/70 hover:text-white" : "text-[#E5BB70] hover:bg-[#5C061F]/50 hover:text-[#E5BB70]"}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="flex min-w-0 items-center gap-2">
            {icon && <span className={theme === "prayer-fire" ? "text-slate-300" : "text-[#E5BB70]"}>{icon}</span>}
            <h1 className="min-w-0 break-words text-2xl font-extrabold">{title}</h1>
          </div>
        </div>
        {subtitle && <p className="text-zinc-400 mb-6 text-sm">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

export function ComingSoonBlock({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-[#E5BB70]/25 bg-[#220D19]/70 p-8 text-center">
      <div className="text-5xl mb-3">🔥</div>
      <p className="text-zinc-300">{text}</p>
    </div>
  );
}