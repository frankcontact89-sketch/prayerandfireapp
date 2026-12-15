/** Folding for user-visible local list searches, not for identity or phone lookup. */
export const normalizeCommunitySearch = (value: string) =>
  value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
