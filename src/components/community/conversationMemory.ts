/** In-memory only. Never store attachments, authorization, or content on disk. */
export function createConversationMemory<Row>(limit = 6, ttlMs = 30_000, now = Date.now) {
  const entries = new Map<string, { at: number; rows: Row[] }>();
  let owner: string | undefined;
  let epoch = 0;
  return {
    read(uid: string, conversation: string) {
      if (owner !== uid) return undefined;
      const entry = entries.get(conversation);
      if (!entry) return undefined;
      if (now() - entry.at >= ttlMs) { entries.delete(conversation); return undefined; }
      return entry.rows;
    },
    write(uid: string, conversation: string, rows: Row[], requestEpoch: number) {
      if (requestEpoch !== epoch) return;
      if (owner !== uid) { owner = uid; entries.clear(); }
      entries.delete(conversation);
      entries.set(conversation, { at: now(), rows });
      if (entries.size > limit) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
    },
    clear() { epoch++; owner = undefined; entries.clear(); },
    epoch: () => epoch,
  };
}
