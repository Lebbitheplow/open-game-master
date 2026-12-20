// How many hit dice a player's own words spend, inside the short rest just
// taken: "Einen Trefferwürfel.", "I spend 2 hit dice", "je dépense deux dés
// de vie", "gasto un dado de golpe". The count is the player's (SRD 5.1,
// Short Rest), and the GM is told to pass it on with take_rest; Qwen asked
// "Wie viele Trefferwürfel?", read "Einen Trefferwürfel." and spent nothing
// (play-test 2026-12-18), so the engine spends what the words name when the
// turn did not (rest-tools.ts spendHitDiceInWords). Null when the words name
// no count of hit dice, refuse them ("keine Trefferwürfel") or ask about them.

const L = "\\p{L}\\p{N}_";
const at = (body: string) => new RegExp(`(?<![${L}])(?:${body})(?![${L}])`, "iu");

const NUMBERS: Record<string, string[]> = {
  english: ["a|an|one|single", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
  german: ["ein|eine|einen|einem|einer", "zwei", "drei", "vier", "fünf|fuenf", "sechs", "sieben", "acht", "neun", "zehn"],
  french: ["un|une|seul|seule", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"],
  spanish: ["un|uno|una|solo", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"],
};

// The die's own name in each language, as the SRD's translations call it.
const NOUN: Record<string, string> = {
  english: "hit\\s+di(?:c)?e",
  german: "trefferwürfel\\p{L}*|trefferwuerfel\\p{L}*",
  french: "dés?\\s+de\\s+vie",
  spanish: "dados?\\s+de\\s+golpe",
};

// Words that say no die at all, or not yet, before the count.
const REFUSE = at("no|none|not|kein|keine|keinen|nicht|aucun|aucune|pas|ningún|ninguno|ninguna|ningun");

export function hitDiceInWords(text: string, language: string): number | null {
  const languages = [language, "english"].filter((name, index, all) => NUMBERS[name] && all.indexOf(name) === index);
  for (const name of languages) {
    const numbers = NUMBERS[name];
    const count = `\\d{1,2}|${numbers.join("|")}`;
    // Up to two words between the count and the die ("zwei meiner
    // Trefferwürfel", "two of my hit dice").
    const pattern = new RegExp(`(?<![${L}])(${count})(?![${L}])(?:\\s+\\p{L}+){0,2}?\\s+(?:${NOUN[name]})(?![${L}])`, "giu");
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      const sentenceStart = Math.max(0, ...[...text.slice(0, start).matchAll(/[.!?\n]/g)].map((mark) => (mark.index ?? 0) + 1));
      const rest = text.slice(start + match[0].length);
      const stop = rest.search(/[.!?\n]/);
      if ((stop >= 0 && rest[stop] === "?") || text.slice(sentenceStart, start).includes("¿") || REFUSE.test(text.slice(sentenceStart, start))) {
        continue;
      }
      const said = match[1].toLowerCase();
      const digits = Number(said);
      const amount = Number.isInteger(digits) && /^\d+$/.test(said) ? digits : numbers.findIndex((words) => at(words).test(said)) + 1;
      if (amount >= 1 && amount <= 20) {
        return amount;
      }
    }
  }
  return null;
}
