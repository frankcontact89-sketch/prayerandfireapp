export const PRAYER_EMOJIS = [
  { value: "🙏", en: "Prayer", es: "Oración", pt: "Oração" },
  { value: "🙌", en: "Praise", es: "Alabanza", pt: "Louvor" },
  { value: "👏", en: "Applause", es: "Aplauso", pt: "Aplauso" },
  { value: "❤️", en: "Heart", es: "Corazón", pt: "Coração" },
  { value: "🔥", en: "Fire", es: "Fuego", pt: "Fogo" },
  { value: "🕊️", en: "Dove", es: "Paloma", pt: "Pomba" },
  { value: "😊", en: "Smile", es: "Sonrisa", pt: "Sorriso" },
  { value: "😂", en: "Laughter", es: "Risa", pt: "Risada" },
  { value: "🥹", en: "Moved", es: "Conmovido", pt: "Emocionado" },
  { value: "😢", en: "Sad", es: "Triste", pt: "Triste" },
  { value: "😭", en: "Crying", es: "Llanto", pt: "Choro" },
  { value: "🥰", en: "Affection", es: "Cariño", pt: "Carinho" },
  { value: "😇", en: "Angel", es: "Ángel", pt: "Anjo" },
  { value: "🤗", en: "Hug", es: "Abrazo", pt: "Abraço" },
  { value: "👍", en: "Thumbs up", es: "Pulgar arriba", pt: "Polegar para cima" },
  { value: "💪", en: "Strength", es: "Fuerza", pt: "Força" },
  { value: "✨", en: "Sparkles", es: "Destellos", pt: "Brilhos" },
  { value: "🎉", en: "Celebration", es: "Celebración", pt: "Celebração" },
] as const;

export const PRAYER_PHRASES = [
  { value: "amen", en: "Amen", es: "Amén", pt: "Amém" },
  { value: "glory", en: "Glory to God", es: "Gloria a Dios", pt: "Glória a Deus" },
  { value: "hallelujah", en: "Hallelujah", es: "Aleluya", pt: "Aleluia" },
  { value: "thank-you", en: "Thank You, Lord", es: "Gracias, Señor", pt: "Obrigado, Senhor" },
  { value: "faithful", en: "God is faithful", es: "Dios es fiel", pt: "Deus é fiel" },
  { value: "holy", en: "Holy, Holy, Holy", es: "Santo, Santo, Santo", pt: "Santo, Santo, Santo" },
] as const;

type Emoji = typeof PRAYER_EMOJIS[number]["value"];
type Phrase = typeof PRAYER_PHRASES[number]["value"];
export type PrayerReaction = { emoji: Emoji } | { phrase: Phrase };
export const PRAYER_FLOATS = ["🔥", "❤️"] as const;
export type PrayerFloat = typeof PRAYER_FLOATS[number];
export const MAX_VISIBLE_PRAYER_FLOATS = 18;
type LivePrayerReaction = PrayerReaction | { float: PrayerFloat };
type Localized = { en: string; es: string; pt: string };

export function localizedReaction(item: Localized, language: string) {
  return item[language === "es" || language === "pt" ? language : "en"];
}

export function prayerReactionText(reaction: PrayerReaction, language: string) {
  if ("emoji" in reaction) return reaction.emoji;
  const phrase = PRAYER_PHRASES.find(item => item.value === reaction.phrase);
  return phrase ? localizedReaction(phrase, language) : "";
}

// Keep the existing emoji wire format; phrases send an ID, never free text or a language.
export function decodePrayerReaction(input: unknown): (LivePrayerReaction & { from: string }) | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const keys = Object.keys(input);
  if (keys.length !== 2 || !keys.includes("from")) return;
  const payload = input as Record<string, unknown>;
  if (typeof payload.from !== "string" || !payload.from) return;
  if (keys.includes("emoji")) {
    const emoji = PRAYER_EMOJIS.find(item => item.value === payload.emoji);
    if (emoji) return { from: payload.from, emoji: emoji.value };
  }
  if (keys.includes("float")) {
    const value = PRAYER_FLOATS.find(emoji => emoji === payload.float);
    if (value) return { from: payload.from, float: value };
  }
  if (keys.includes("phrase")) {
    const phrase = PRAYER_PHRASES.find(item => item.value === payload.phrase);
    if (phrase) return { from: payload.from, phrase: phrase.value };
  }
}

// Separate from the personal reaction delay: allow quick taps, but limit each sender.
export function createPrayerFloatLimiter() {
  const windows = new Map<string, number[]>();
  return {
    accept(sender: string, now: number) {
      const recent = (windows.get(sender) ?? []).filter(time => now - time < 1000);
      if (recent.length >= 6) return false;
      recent.push(now);
      windows.set(sender, recent);
      return true;
    },
    remove(sender: string) { windows.delete(sender); },
    clear() { windows.clear(); },
  };
}
