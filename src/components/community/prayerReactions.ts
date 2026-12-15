export const PRAYER_EMOJIS = [
  { value: "🙏", en: "Prayer", es: "Oración", pt: "Oração" },
  { value: "🙌", en: "Praise", es: "Alabanza", pt: "Louvor" },
  { value: "🔥", en: "Fire", es: "Fuego", pt: "Fogo" },
  { value: "❤️", en: "Heart", es: "Corazón", pt: "Coração" },
  { value: "🕊️", en: "Dove", es: "Paloma", pt: "Pomba" },
  { value: "👏", en: "Applause", es: "Aplauso", pt: "Aplauso" },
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
export function decodePrayerReaction(input: unknown): (PrayerReaction & { from: string }) | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const keys = Object.keys(input);
  if (keys.length !== 2 || !keys.includes("from")) return;
  const payload = input as Record<string, unknown>;
  if (typeof payload.from !== "string" || !payload.from) return;
  if (keys.includes("emoji")) {
    const emoji = PRAYER_EMOJIS.find(item => item.value === payload.emoji);
    if (emoji) return { from: payload.from, emoji: emoji.value };
  }
  if (keys.includes("phrase")) {
    const phrase = PRAYER_PHRASES.find(item => item.value === payload.phrase);
    if (phrase) return { from: payload.from, phrase: phrase.value };
  }
}
