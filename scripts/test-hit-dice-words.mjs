// The hit dice a player's own words spend inside the short rest just taken
// (src/lib/dm/hit-dice-words-logic.ts). Play-test 2026-12-18: "Einen
// Trefferwürfel." answered the GM's question and nothing was spent.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { asksAboutHitDice, hitDiceInWords } = await import("../src/lib/dm/hit-dice-words-logic.ts");

for (const [language, text, count] of [
  ["german", "Einen Trefferwürfel.", 1],
  ["german", "Kara gibt zwei Trefferwürfel aus.", 2],
  ["german", "Ich nutze 3 meiner Trefferwürfel", 3],
  ["german", "Keine Trefferwürfel, danke.", null],
  ["german", "Wie viele Trefferwürfel habe ich noch?", null],
  ["german", "Kara macht eine kurze Rast (Trefferwürfel ausgeben).", null],
  ["german", "I spend 2 hit dice.", 2],
  ["english", "I spend a hit die.", 1],
  ["english", "Two hit dice, please.", 2],
  ["english", "I don't spend any hit dice.", null],
  ["english", "How many hit dice do I have?", null],
  ["french", "Je dépense deux dés de vie.", 2],
  ["french", "Un dé de vie.", 1],
  ["french", "Je ne dépense aucun dé de vie.", null],
  ["spanish", "Gasto un dado de golpe.", 1],
  ["spanish", "Tres dados de golpe.", 3],
  ["spanish", "¿Cuántos dados de golpe me quedan?", null],
  // The same spends in the other ways a player writes them.
  ["english", "We take a short rest and I spend two of my hit dice.", 2],
  ["english", "I'll take one more hit die.", 1],
  ["english", "I'd like two hit dice, please.", 2],
  ["english", "Since I'm at 3 HP, I spend two hit dice.", 2],
  ["english", "I have three left, so I spend two hit dice.", 2],
  ["english", "2 HD.", 2],
  ["english", "I spend 2HD.", 2],
  ["german", "Ich gebe noch einen weiteren Trefferwürfel aus.", 1],
  ["german", "Nur einen Trefferwürfel.", 1],
  ["german", "Ich habe 5 TP, also zwei Trefferwürfel.", 2],
  ["german", "2 TW.", 2],
  ["french", "J'utilise deux de mes dés de vie.", 2],
  ["french", "Un autre dé de vie.", 1],
  ["spanish", "Uso dos de mis dados de golpe.", 2],
  ["spanish", "Un solo dado de golpe.", 1],
]) {
  assert.equal(hitDiceInWords(text, language), count, `${language}: ${text}`);
}

// Words that hold a count beside the die's name and spend nothing: what the
// character has, has left or spent before, a spend only weighed or turned
// down, and an amount no number names. Each spent dice on the first reader.
for (const [language, text] of [
  ["english", "I have two hit dice left."],
  ["english", "I've got two hit dice."],
  ["english", "I already spent two hit dice."],
  ["english", "Kara used two hit dice on her sheet."],
  ["english", "I should spend two hit dice. Thoughts"],
  ["english", "Maybe one or two hit dice."],
  ["english", "I won't spend a hit die."],
  ["english", "I don't want to spend a single hit die."],
  ["english", "I spend a few hit dice."],
  ["english", "A couple of hit dice."],
  ["english", "Two hit dice left."],
  ["german", "Ich habe noch zwei Trefferwürfel."],
  ["german", "Ich habe zwei Trefferwürfel ausgegeben."],
  ["german", "Mir bleiben zwei Trefferwürfel übrig."],
  ["german", "Ich gebe ein paar Trefferwürfel aus."],
  ["german", "Ich sollte zwei Trefferwürfel ausgeben, oder"],
  ["french", "Il me reste deux dés de vie."],
  ["french", "J'ai deux dés de vie."],
  ["french", "J'ai déjà dépensé deux dés de vie."],
  ["french", "Je dépense quelques dés de vie."],
  ["spanish", "Me quedan dos dados de golpe."],
  ["spanish", "Tengo dos dados de golpe."],
  ["spanish", "Ya gasté dos dados de golpe."],
]) {
  assert.equal(hitDiceInWords(text, language), null, `no spend, ${language}: ${text}`);
}

// A sentence that names another of the party is about their dice.
assert.equal(hitDiceInWords("Kara should really spend two hit dice.", "english", { others: ["Kara"] }), null);
assert.equal(hitDiceInWords("Kara, spend two hit dice!", "english", { others: ["Kara"] }), null);
assert.equal(hitDiceInWords("Kara gibt zwei Trefferwürfel aus.", "german", { others: ["Kara"] }), null);
assert.equal(hitDiceInWords("Kara rests. I spend two hit dice.", "english", { others: ["Kara"] }), 2, "the next sentence is the speaker's own");

// A count said alone answers the GM's question about hit dice, and only that.
for (const [language, text, count] of [
  ["german", "Einen.", 1],
  ["german", "Zwei, bitte.", 2],
  ["german", "Ja, zwei.", 2],
  ["english", "Two.", 2],
  ["english", "Just one, please.", 1],
  ["english", "3", 3],
  ["french", "Deux.", 2],
  ["spanish", "Uno.", 1],
  ["english", "Two?", null],
  ["english", "A.", null],
  ["english", "None.", null],
  ["german", "Keinen.", null],
  ["german", "Zwei oder drei.", null],
  ["english", "I look around the two tents.", null],
]) {
  assert.equal(hitDiceInWords(text, language, { asked: true }), count, `asked, ${language}: ${text}`);
  assert.equal(hitDiceInWords(text, language), null, `not asked, ${language}: ${text}`);
}
assert.equal(asksAboutHitDice("Die Stunde vergeht. Wie viele Trefferwürfel gibt Kara aus?", "german"), true);
assert.equal(asksAboutHitDice("The hour passes. How many hit dice does Kara spend?", "german"), true, "English is read at every table");
assert.equal(asksAboutHitDice("Kara spends a hit die and feels better. What next?", "english"), false, "the question names no hit die");
assert.equal(asksAboutHitDice("Sie ruht.", "german"), false);

console.log("test-hit-dice-words: a player's words name the hit dice they spend, in four languages, and nothing else does");
