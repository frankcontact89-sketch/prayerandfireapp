import { useEffect, useState } from "react";
import { isPreviewSpeaker, SPEAKER_TTL_MS, type PreviewParticipant } from "./prayerPresencePreview";

type Locale = (en: string, es: string, pt: string) => string;
type Profile = { id: string; name: string; avatar?: string | null };

export default function LivePrayerPreview({ people, profiles, name, L, onJoin }: {
  people: PreviewParticipant[];
  profiles: Profile[];
  name: string;
  L: Locale;
  onJoin: () => void;
}) {
  const [, setClock] = useState(0);
  const now = Date.now();
  const expiry = Math.min(Infinity, ...people.filter(person => isPreviewSpeaker(person, now)).map(person => person.speakingAt! + SPEAKER_TTL_MS));
  useEffect(() => {
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(() => setClock(value => value + 1), Math.max(1, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [expiry]);
  if (!people.length) return null;
  const roster = new Map(profiles.map(profile => [profile.id, profile]));
  const live = L("Prayer live", "Oración en vivo", "Oração ao vivo");
  return <section aria-label={live} className="z-10 mx-3 my-2 shrink-0 rounded-2xl border border-[#B7893E]/50 bg-card px-3 py-2 text-card-foreground shadow-sm">
    <header className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-xs font-semibold"><span aria-hidden="true" className="size-2 rounded-full bg-[#B7893E]" />{live} <span className="truncate font-normal text-muted-foreground">· {name}</span></div>
        <p className="text-xs text-muted-foreground">{people.length === 1 ? L("1 connected", "1 conectado", "1 conectado") : L(`${people.length} connected`, `${people.length} conectados`, `${people.length} conectados`)}</p>
      </div>
      <button type="button" aria-label={L(`Join prayer in ${name}`, `Unirse a la oración en ${name}`, `Entrar na oração em ${name}`)} className="min-h-11 shrink-0 rounded-full bg-[#5C061F] px-4 text-sm font-semibold text-[#FFE2A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7893E]" onClick={onJoin}>{L("Join", "Unirse", "Entrar")}</button>
    </header>
    <ul className="mt-1.5 flex max-w-full gap-2 overflow-x-auto py-1">
      {people.map(person => {
        const profile = roster.get(person.id);
        const display = person.name || profile?.name || L("Member", "Miembro", "Membro");
        const speaking = isPreviewSpeaker(person, now);
        return <li key={person.id} className="w-[5rem] shrink-0 text-center">
          <div className={`relative mx-auto grid size-8 place-items-center rounded-full bg-secondary text-xs font-semibold ${speaking ? "ring-2 ring-[#B7893E]" : ""}`}>
            {display.charAt(0).toUpperCase()}
            {profile?.avatar && <img key={profile.avatar} src={profile.avatar} alt="" loading="lazy" className="absolute inset-0 size-full rounded-full object-cover" onError={event => { event.currentTarget.hidden = true; }} />}
          </div>
          <span className="block truncate text-xs" title={display}>{display}</span>
          <span className="block truncate text-[11px] text-muted-foreground">{speaking ? L("Speaking", "Hablando", "Falando") : L("Listening", "Escuchando", "Ouvindo")}</span>
        </li>;
      })}
    </ul>
  </section>;
}
