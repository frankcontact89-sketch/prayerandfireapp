import assert from "node:assert/strict";
import test from "node:test";
import { createPrayerFloatLimiter, decodePrayerReaction, prayerReactionText, PRAYER_EMOJIS, PRAYER_PHRASES } from "../src/components/community/prayerReactions.ts";

test("the panel is limited to the eighteen approved emojis and six expressions", () => {
  assert.deepEqual(PRAYER_EMOJIS.map(x => x.value), ["🙏", "🙌", "👏", "❤️", "🔥", "🕊️", "😊", "😂", "🥹", "😢", "😭", "🥰", "😇", "🤗", "👍", "💪", "✨", "🎉"]);
  assert.deepEqual(PRAYER_PHRASES.map(x => x.es), ["Amén", "Gloria a Dios", "Aleluya", "Gracias, Señor", "Dios es fiel", "Santo, Santo, Santo"]);
  for (const item of [...PRAYER_PHRASES, ...PRAYER_EMOJIS]) for (const l of ["en", "es", "pt"]) assert.ok(item[l]);
});
test("wire IDs translate on each receiver and emoji wire format is unchanged", () => {
  const { from, ...reaction } = decodePrayerReaction({ from: "participant", phrase: "glory" });
  assert.equal(from, "participant");
  assert.equal(prayerReactionText(reaction, "en"), "Glory to God");
  assert.equal(prayerReactionText(reaction, "es"), "Gloria a Dios");
  assert.equal(prayerReactionText(reaction, "pt"), "Glória a Deus");
  assert.deepEqual(decodePrayerReaction({ from, emoji: "❤️" }), { from, emoji: "❤️" });
});
test("fabricated text, unsupported emoji, non-string sender and mixed payloads are not accepted", () => {
  for (const unknown of [null, [], { from: "a", text: "<img>" }, { from: "a", phrase: "__proto__" },
    { from: 1, phrase: "amen" }, { from: "a", emoji: "🫠" }, { from: "a", phrase: "amen", emoji: "🙏" },
    { from: "a", phrase: "amen", language: "es" }]) assert.equal(decodePrayerReaction(unknown), undefined);
});

test("live hearts and fires are distinct, and fast taps use a bounded per-member window", () => {
  assert.deepEqual(decodePrayerReaction({ from: "a", float: "❤️" }), { from: "a", float: "❤️" });
  assert.deepEqual(decodePrayerReaction({ from: "a", float: "🔥" }), { from: "a", float: "🔥" });
  assert.equal(decodePrayerReaction({ from: "a", float: "👏" }), undefined);
  assert.equal(decodePrayerReaction({ from: "a", float: "🔥", emoji: "🙏" }), undefined);
  const limit = createPrayerFloatLimiter();
  for (let i = 0; i < 6; i++) assert.equal(limit.accept("a", i * 10), true);
  assert.equal(limit.accept("a", 60), false);
  assert.equal(limit.accept("b", 60), true);
  assert.equal(limit.accept("a", 1000), true);
  limit.remove("a");
  assert.equal(limit.accept("a", 1001), true);
  limit.clear();
  assert.equal(limit.accept("a", 1002), true);
});
