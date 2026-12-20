// The hit dice a player's own words spend inside the short rest just taken
// (src/lib/dm/hit-dice-words-logic.ts). Play-test 2026-12-18: "Einen
// Trefferwürfel." answered the GM's question and nothing was spent.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { hitDiceInWords } = await import("../src/lib/dm/hit-dice-words-logic.ts");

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
]) {
  assert.equal(hitDiceInWords(text, language), count, `${language}: ${text}`);
}
console.log("test-hit-dice-words: a player's words name the hit dice they spend, in four languages");
