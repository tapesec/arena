import assert from "node:assert/strict";
import test from "node:test";
import { CHAT_MAX_LENGTH, cleanChatText, maskInsults } from "./chat";

test("Chat text: one line, cut, without what cannot be seen, emojis whole", () => {
  assert.equal(cleanChatText("  Salut \n\n tout le\tmonde ! 👋 "), "Salut tout le monde ! 👋");
  assert.equal(cleanChatText("a\u202eb\u200bc\u0000d"), "abcd");
  for (const emoji of ["⚔️", "🛡️", "❤️", "👨‍👩‍👧", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "👍🏽", "🇫🇷"]) assert.equal(cleanChatText(emoji), emoji);
  assert.equal(cleanChatText("é e\u0301"), "é e\u0301");
  assert.equal(cleanChatText(`z${"\u0301".repeat(50)}`), "z\u0301\u0301");
  assert.equal([...cleanChatText("🔥".repeat(500))].length, CHAT_MAX_LENGTH);
  for (const nothing of ["", "   ", "\u200b\u200b", "\u200d", "\ufe0f", "\u2800", "\u{e0041}\u{e0042}", "\ufff9", "\u{1d173}", 12, null, undefined, {}]) assert.equal(cleanChatText(nothing), "");
  assert.equal(cleanChatText("日本語 مرحبا привет"), "日本語 مرحبا привет");
});

test("Insults: masked as whole words, whatever their spelling; ordinary words are left alone", () => {
  assert.equal(maskInsults("Quel connard, ce ENCULÉ !"), "Quel ***, ce *** !");
  assert.equal(maskInsults("puuuute f4ggot b1tch"), "*** *** ***");
  for (const fine of ["Constitution de l'équipe", "je suis en retard", "salut con todos", "Scunthorpe", "assez réputé", "on discute", "class 1v1", "un pique-nique", "une tapette à mouches", "a chink in the armor", "Kike", "3v3 à 20h45", "passe, connais, dispute"]) assert.equal(maskInsults(fine), fine);
});
